pub mod render;
pub mod verify;

use crate::features::pipeline::agent::AgentClient;
use crate::features::pipeline::executor::PipelineLimits;
use crate::features::pipeline::job::JobFactory;
use crate::features::pipeline::job::PipelineJob;
use crate::features::pipeline::job::TaskOutcome;
use crate::features::pipeline::jobs::image::ImageEngine;
use crate::features::pipeline::jobs::review::Revision;
use crate::features::pipeline::jobs::review::SAVE_PROGRESS;
use crate::features::pipeline::jobs::review::attempt_progress;
use crate::features::pipeline::jobs::review::check_cancel;
use crate::features::pipeline::jobs::review::failed;
use crate::features::pipeline::jobs::review::failed_issues;
use crate::features::pipeline::jobs::review::log_checks;
use crate::features::pipeline::jobs::review::passed;
use crate::features::pipeline::jobs::review::revisions_of;
use crate::features::pipeline::jobs::script::source::chapter_ids;
use crate::features::pipeline::jobs::script::source::project_of;
use crate::features::pipeline::jobs::storybook::StorybookHost;
use crate::features::pipeline::jobs::storybook::frames::render::BeatNotes;
use crate::features::pipeline::jobs::storybook::frames::render::Canvas;
use crate::features::pipeline::jobs::storybook::frames::render::Round;
use crate::features::pipeline::jobs::storybook::frames::render::render_round;
use crate::features::pipeline::jobs::storybook::frames::verify::FrameReview;
use crate::features::pipeline::jobs::storybook::frames::verify::verify;
use crate::features::pipeline::jobs::vision::Looker;
use crate::features::pipeline::jobs::vision::SCORE_ISSUE;
use crate::features::pipeline::jobs::vision::vision_client;
use crate::features::pipeline::log::TaskLog;
use crate::features::pipeline::models::JobOwner;
use crate::features::pipeline::models::LogLevel;
use crate::features::pipeline::models::PipelineCheck;
use crate::features::pipeline::models::PipelineError;
use crate::features::pipeline::models::PipelineIssue;
use crate::features::pipeline::models::PipelineResult;
use crate::features::pipeline::models::PipelineTask;
use crate::features::pipeline::models::TaskRequest;
use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::service::LookbookWorkspace;
use crate::features::production::storybook::files::StorybookFiles;
use crate::features::production::storybook::models::Beat;
use crate::features::production::storybook::models::BeatSheet;
use crate::features::production::storybook::rules::has_image;
use crate::features::settings::prompts::styles::project_art_style;
use crate::features::workspace::session::WorkspaceSession;
use serde::Deserialize;
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;

pub const KIND_STORYBOOK_IMAGES: &str = "storybookImages";
const SCOPE: &str = "storybook";
const WRITER_FEATURE: &str = "assistant";
const WRITER_LABEL: &str = "pipeline";
const VERIFIER_FEATURE: &str = "verifier";
const MAX_ATTEMPTS: u32 = 5;
const BEAT_PREFIX: &str = "beat:";
const NO_BEATS: &str = "the chapter has no beats yet";
const ALL_DRAWN: &str = "every beat already has a picture";
const START_PROGRESS: u8 = 10;
const DRAW_PROGRESS: u8 = 55;

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FramesSettings {
    pub engine: ImageEngine,
    pub redraw: bool,
    pub max_attempts: u32,
}

struct Chapter<'a> {
    id: &'a str,
    dir: &'a Path,
    canvas: Canvas<'a>,
    log: &'a TaskLog,
    progress: &'a dyn Fn(u8),
    cancel: &'a AtomicBool,
}

struct Drawn {
    beats: Vec<u32>,
    failed: Vec<(u32, String)>,
}

pub struct FramesJob {
    host: Arc<dyn StorybookHost>,
    dir: PathBuf,
    project_id: i64,
    settings: FramesSettings,
    writer: AgentClient,
    verifier: AgentClient,
    revisions: HashMap<String, Revision>,
}

impl FramesJob {
    fn project_dir(&self) -> Result<PathBuf, TaskOutcome> {
        self.host
            .projects()
            .map_err(failed)?
            .project_dir(self.project_id)
            .map_err(failed)
    }

    fn book(&self) -> Result<LookbookBook, TaskOutcome> {
        let projects = self.host.projects().map_err(failed)?;
        Ok(LookbookWorkspace::new(projects)
            .get(self.project_id)
            .map_err(failed)?
            .unwrap_or_default())
    }

    fn style(&self) -> Result<String, TaskOutcome> {
        let projects = self.host.projects().map_err(failed)?;
        Ok(project_art_style(projects, self.project_id)
            .map_err(failed)?
            .prompt())
    }

    fn workers(&self) -> usize {
        self.host.settings().load().map_or_else(
            |_| PipelineLimits::default().max_tasks,
            |settings| PipelineLimits::from(settings.general.pipelines).max_tasks,
        )
    }

    fn feedback_of(&self, chapter_id: &str) -> Vec<PipelineIssue> {
        self.revisions
            .get(chapter_id)
            .map(|revision| revision.feedback.clone())
            .unwrap_or_default()
    }

    fn first_targets(&self, sheet: &BeatSheet, feedback: &[PipelineIssue]) -> Vec<u32> {
        let targeted = beat_targets(feedback);
        if !targeted.is_empty() {
            return targeted;
        }
        sheet
            .beats
            .iter()
            .filter(|beat| self.settings.redraw || !has_image(beat))
            .map(|beat| beat.no)
            .collect()
    }

    fn draw(
        &self,
        chapter: &Chapter,
        targets: &[u32],
        feedback: &[PipelineIssue],
        attempt: u32,
    ) -> Result<Drawn, TaskOutcome> {
        let sheet = read_sheet(chapter.dir, chapter.id)?;
        let beats: Vec<Beat> = sheet
            .beats
            .into_iter()
            .filter(|beat| targets.contains(&beat.no))
            .collect();
        chapter.log.line(&format!(
            "attempt {attempt}: drawing {} beats with {} workers",
            beats.len(),
            self.workers().min(beats.len())
        ));
        let progress = |done: usize, total: usize| {
            (chapter.progress)(draw_progress(attempt, done, total));
        };
        let notes = notes_of(feedback);
        let rendered = render_round(
            &chapter.canvas,
            Round {
                dir: chapter.dir,
                chapter_id: chapter.id,
                beats,
                notes: &notes,
                workers: self.workers(),
                log: chapter.log,
                progress: &progress,
                cancel: chapter.cancel,
            },
        )?;
        self.host.storybook_changed(self.project_id);
        check_cancel(chapter.cancel)?;
        Ok(Drawn {
            beats: rendered.drawn,
            failed: rendered.failed,
        })
    }

    fn checks_of(
        &self,
        chapter: &Chapter,
        drawn: &Drawn,
    ) -> Result<Vec<PipelineCheck>, TaskOutcome> {
        let sheet = read_sheet(chapter.dir, chapter.id)?;
        let review = FrameReview {
            sheet: &sheet,
            book: chapter.canvas.book,
            drawn: &drawn.beats,
            failed: &drawn.failed,
        };
        let looker = Looker {
            client: vision_client([&self.verifier, &self.writer]),
            log: chapter.log,
            cancel: chapter.cancel,
        };
        Ok(verify(&review, &looker))
    }

    fn draw_verified(
        &self,
        chapter: &Chapter,
        first: Vec<u32>,
        feedback: Vec<PipelineIssue>,
    ) -> Result<(), TaskOutcome> {
        let mut targets = first;
        let mut feedback = feedback;
        let mut drawn_total: Vec<u32> = Vec::new();
        let mut attempt = 1;
        loop {
            let drawn = self.draw(chapter, &targets, &feedback, attempt)?;
            remember(&mut drawn_total, &drawn.beats);
            if drawn_total.is_empty()
                && let Some((_, error)) = drawn.failed.first()
                && attempt > self.settings.max_attempts
            {
                return Err(TaskOutcome::Failed(error.clone()));
            }
            (chapter.progress)(attempt_progress(attempt));
            let checks = self.checks_of(chapter, &drawn)?;
            log_checks(chapter.log, &checks);
            check_cancel(chapter.cancel)?;
            if passed(&checks) || attempt > self.settings.max_attempts {
                (chapter.progress)(SAVE_PROGRESS);
                report(chapter.log, drawn_total.len(), checks, attempt);
                return Ok(());
            }
            feedback = failed_issues(&checks);
            targets = redraw_targets(&feedback, &drawn, &targets);
            chapter.log.level(
                LogLevel::Warn,
                &format!(
                    "check did not pass, redrawing {} beats (attempt {})",
                    targets.len(),
                    attempt + 1
                ),
            );
            attempt += 1;
        }
    }
}

impl PipelineJob for FramesJob {
    fn kind(&self) -> &'static str {
        KIND_STORYBOOK_IMAGES
    }

    fn owner(&self) -> JobOwner {
        JobOwner::Project(self.project_id)
    }

    fn scope(&self) -> String {
        SCOPE.to_string()
    }

    fn dir(&self) -> &Path {
        &self.dir
    }

    fn params(&self) -> serde_json::Value {
        serde_json::to_value(self.settings).unwrap_or_default()
    }

    fn validate(&self, tasks: &[TaskRequest]) -> PipelineResult<()> {
        let sources = self.host.sources().map_err(PipelineError::invalid)?;
        let project = project_of(&sources, self.project_id).map_err(PipelineError::invalid)?;
        let known = chapter_ids(&sources, &project).map_err(PipelineError::invalid)?;
        for task in tasks {
            if !known.contains(&task.chapter_id) {
                return Err(PipelineError::not_found(format!(
                    "chapter {} does not exist in project {}",
                    task.chapter_id, self.project_id
                )));
            }
        }
        Ok(())
    }

    fn batch_key(&self, task: &PipelineTask) -> Option<String> {
        Some(task.id.to_string())
    }

    fn prepare(&self) -> Result<(), String> {
        Ok(())
    }

    fn run(
        &self,
        task: &PipelineTask,
        log: &TaskLog,
        progress: &dyn Fn(u8),
        cancel: &AtomicBool,
    ) -> Result<(), TaskOutcome> {
        check_cancel(cancel)?;
        let dir = self.project_dir()?;
        let sheet = read_sheet(&dir, &task.chapter_id)?;
        if sheet.beats.is_empty() {
            return Err(TaskOutcome::Failed(NO_BEATS.to_string()));
        }
        let feedback = self.feedback_of(&task.chapter_id);
        if !feedback.is_empty() {
            log.line(&format!(
                "rerun with {} comments from the previous run",
                feedback.len()
            ));
        }
        let targets = self.first_targets(&sheet, &feedback);
        if targets.is_empty() {
            log.level(LogLevel::Ok, ALL_DRAWN);
            log.set_result(ALL_DRAWN);
            return Ok(());
        }
        let book = self.book()?;
        let style = self.style()?;
        let chapter = Chapter {
            id: &task.chapter_id,
            dir: &dir,
            canvas: Canvas {
                host: self.host.as_ref(),
                project_id: self.project_id,
                engine: self.settings.engine,
                book: &book,
                style: &style,
            },
            log,
            progress,
            cancel,
        };
        progress(START_PROGRESS);
        self.draw_verified(&chapter, targets, feedback)
    }
}

pub struct FramesJobFactory {
    host: Arc<dyn StorybookHost>,
}

impl FramesJobFactory {
    pub fn new(host: Arc<dyn StorybookHost>) -> Self {
        Self { host }
    }
}

impl JobFactory for FramesJobFactory {
    fn kind(&self) -> &'static str {
        KIND_STORYBOOK_IMAGES
    }

    fn create(
        &self,
        _session: &WorkspaceSession,
        owner: JobOwner,
        params: &serde_json::Value,
    ) -> PipelineResult<Box<dyn PipelineJob>> {
        let project_id = owner.require_project()?;
        let projects = self
            .host
            .projects()
            .map_err(|error| PipelineError::invalid(error.detail))?;
        let dir = projects.dir().to_path_buf();
        let mut settings: FramesSettings = serde_json::from_value(params.clone())
            .map_err(|error| PipelineError::invalid(format!("params are malformed: {error}")))?;
        settings.max_attempts = settings.max_attempts.min(MAX_ATTEMPTS);
        Ok(Box::new(FramesJob {
            writer: AgentClient::new(self.host.settings(), WRITER_FEATURE, WRITER_LABEL),
            verifier: AgentClient::new(self.host.settings(), VERIFIER_FEATURE, VERIFIER_FEATURE),
            host: self.host.clone(),
            dir,
            project_id,
            settings,
            revisions: revisions_of(params)?,
        }))
    }
}

fn read_sheet(dir: &Path, chapter_id: &str) -> Result<BeatSheet, TaskOutcome> {
    Ok(StorybookFiles::new(dir)
        .read_sheet(chapter_id)
        .map_err(failed)?
        .unwrap_or_default())
}

fn beat_no(issue: &PipelineIssue) -> Option<u32> {
    issue
        .target
        .as_deref()?
        .strip_prefix(BEAT_PREFIX)?
        .parse()
        .ok()
}

fn beat_targets(feedback: &[PipelineIssue]) -> Vec<u32> {
    let mut targets: Vec<u32> = Vec::new();
    remember(
        &mut targets,
        &feedback.iter().filter_map(beat_no).collect::<Vec<_>>(),
    );
    targets.sort_unstable();
    targets
}

fn redraw_targets(feedback: &[PipelineIssue], drawn: &Drawn, previous: &[u32]) -> Vec<u32> {
    let targeted = beat_targets(feedback);
    if !targeted.is_empty() {
        return targeted;
    }
    let mut fallback = drawn.beats.clone();
    remember(
        &mut fallback,
        &drawn.failed.iter().map(|(no, _)| *no).collect::<Vec<_>>(),
    );
    if fallback.is_empty() {
        return previous.to_vec();
    }
    fallback.sort_unstable();
    fallback
}

fn notes_of(feedback: &[PipelineIssue]) -> BeatNotes {
    let mut notes = BeatNotes::new();
    for issue in feedback.iter().filter(|issue| issue.code != SCORE_ISSUE) {
        if let Some(no) = beat_no(issue) {
            notes
                .entry(no)
                .or_default()
                .push(format!("- {}", issue.message));
        }
    }
    notes
}

fn remember(known: &mut Vec<u32>, beats: &[u32]) {
    for no in beats {
        if !known.contains(no) {
            known.push(*no);
        }
    }
}

fn draw_progress(attempt: u32, done: usize, total: usize) -> u8 {
    if attempt > 1 {
        return attempt_progress(attempt);
    }
    let span = usize::from(DRAW_PROGRESS - START_PROGRESS);
    let step = span * done / total.max(1);
    START_PROGRESS + u8::try_from(step).unwrap_or(0)
}

fn report(log: &TaskLog, images: usize, checks: Vec<PipelineCheck>, attempts: u32) {
    let summary = format!("{images} pictures");
    if passed(&checks) {
        log.level(
            LogLevel::Ok,
            &format!("check passed after {attempts} attempts: {summary}"),
        );
        log.set_result(&summary);
    } else {
        let note = format!("check did not pass after {attempts} attempts");
        log.level(
            LogLevel::Warn,
            &format!("{note}, kept for review: {summary}"),
        );
        log.set_result(&format!("{summary} · {note}"));
    }
    log.set_checks(checks, attempts);
}
