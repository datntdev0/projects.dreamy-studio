pub mod render;
pub mod verify;

use crate::features::pipeline::agent::AgentClient;
use crate::features::pipeline::job::HostOpener;
use crate::features::pipeline::job::JobFactory;
use crate::features::pipeline::job::PipelineJob;
use crate::features::pipeline::job::TaskOutcome;
use crate::features::pipeline::jobs::image::ImageEngine;
use crate::features::pipeline::jobs::review::Revision;
use crate::features::pipeline::jobs::review::SAVE_PROGRESS;
use crate::features::pipeline::jobs::review::check_cancel;
use crate::features::pipeline::jobs::review::failed;
use crate::features::pipeline::jobs::review::failed_issues;
use crate::features::pipeline::jobs::review::log_checks;
use crate::features::pipeline::jobs::review::merged_checks;
use crate::features::pipeline::jobs::review::passed;
use crate::features::pipeline::jobs::review::revisions_of;
use crate::features::pipeline::jobs::script::source::chapter_ids;
use crate::features::pipeline::jobs::script::source::project_of;
use crate::features::pipeline::jobs::storybook::StorybookHost;
use crate::features::pipeline::jobs::storybook::frames::render::BeatNotes;
use crate::features::pipeline::jobs::storybook::frames::render::Canvas;
use crate::features::pipeline::jobs::storybook::frames::render::Easel;
use crate::features::pipeline::jobs::storybook::frames::render::beat_id;
use crate::features::pipeline::jobs::storybook::frames::render::beat_label;
use crate::features::pipeline::jobs::storybook::frames::render::beat_no_of;
use crate::features::pipeline::jobs::storybook::frames::verify::verify_beat;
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
use crate::features::pipeline::models::PipelineSchedule;
use crate::features::pipeline::models::PipelineTask;
use crate::features::pipeline::models::RunPhase;
use crate::features::pipeline::models::SubtaskRequest;
use crate::features::pipeline::models::TaskRequest;
use crate::features::pipeline::subtask::Subtasks;
use crate::features::pipeline::subtask::any_cancelled;
use crate::features::pipeline::subtask::failures;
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
use std::sync::atomic::AtomicU32;
use std::sync::atomic::Ordering;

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

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FramesSettings {
    pub engine: ImageEngine,
    pub redraw: bool,
    pub max_attempts: u32,
}

struct Chapter<'a> {
    easel: Easel<'a>,
    looker: Looker<'a>,
    log: &'a TaskLog,
    cancel: &'a AtomicBool,
    subtasks: &'a Subtasks<'a>,
    notes: BeatNotes,
    attempts: AtomicU32,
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

    fn feedback_of(&self, chapter_id: &str) -> Vec<PipelineIssue> {
        self.revisions
            .get(chapter_id)
            .map(|revision| revision.feedback.clone())
            .unwrap_or_default()
    }

    fn first_targets(
        &self,
        sheet: &BeatSheet,
        feedback: &[PipelineIssue],
        requested: &[u32],
    ) -> Vec<u32> {
        let mut targeted: Vec<u32> = feedback
            .iter()
            .filter_map(beat_no)
            .chain(requested.iter().copied())
            .filter(|no| sheet.beats.iter().any(|beat| beat.no == *no))
            .collect();
        targeted.sort_unstable();
        targeted.dedup();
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

    fn draw_beats(
        &self,
        chapter: &Chapter,
        beats: &[(String, Beat)],
        progress: &dyn Fn(u8),
    ) -> Result<(), TaskOutcome> {
        chapter.log.line(&format!("drawing {} beats", beats.len()));
        let beat_progress = |done: usize, total: usize| progress(draw_progress(done, total));
        let outcomes =
            chapter
                .subtasks
                .run(beats, |beat| self.draw_beat(chapter, beat), &beat_progress);
        let checks = merged_checks(&chapter.subtasks.checks());
        let attempts = chapter.attempts.load(Ordering::SeqCst);
        log_checks(chapter.log, &checks);
        chapter.log.set_checks(checks.clone(), attempts);
        let failures = failures(&outcomes);
        if let Some((_, error)) = failures.first() {
            return Err(TaskOutcome::Failed(format!(
                "{} of {} beats failed: {error}",
                failures.len(),
                outcomes.len()
            )));
        }
        if any_cancelled(&outcomes) {
            return Err(TaskOutcome::Cancelled);
        }
        progress(SAVE_PROGRESS);
        report(chapter.log, outcomes.len(), &checks, attempts);
        Ok(())
    }

    fn draw_beat(&self, chapter: &Chapter, beat: &Beat) -> Result<(), TaskOutcome> {
        let id = beat_id(beat.no);
        let mut notes = chapter.notes.get(&beat.no).cloned().unwrap_or_default();
        let mut attempt = 0;
        loop {
            attempt += 1;
            check_cancel(chapter.cancel)?;
            chapter.subtasks.attempt(&id, attempt);
            chapter.attempts.fetch_max(attempt, Ordering::SeqCst);
            chapter.subtasks.phase(&id, RunPhase::Generating);
            let last = attempt > self.settings.max_attempts;
            let drawn = match chapter.easel.draw(beat, &notes) {
                Ok(drawn) => drawn,
                Err(error) if last => return Err(TaskOutcome::Failed(error)),
                Err(_) => continue,
            };
            chapter.subtasks.phase(&id, RunPhase::Verifying);
            let checks = verify_beat(&drawn, &chapter.looker);
            check_cancel(chapter.cancel)?;
            log_verdict(chapter.log, beat.no, &checks, attempt, last);
            if last || passed(&checks) {
                chapter.subtasks.verified(&id, checks, attempt);
                return Ok(());
            }
            notes = notes_of(&failed_issues(&checks))
                .remove(&beat.no)
                .unwrap_or_default();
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
            validate_beats(task)?;
        }
        Ok(())
    }

    fn schedule(&self) -> PipelineSchedule {
        PipelineSchedule::SEQUENTIAL_STEPS_CONCURRENT_SUBTASKS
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
        subtasks: &Subtasks,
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
        let requested = requested_beats(task);
        let targets = self.first_targets(&sheet, &feedback, &requested);
        subtasks.plan(&beat_requests(&targets));
        if targets.is_empty() {
            log.level(LogLevel::Ok, ALL_DRAWN);
            log.set_result(ALL_DRAWN);
            return Ok(());
        }
        let book = self.book()?;
        let style = self.style()?;
        let canvas = Canvas {
            host: self.host.as_ref(),
            project_id: self.project_id,
            engine: self.settings.engine,
            book: &book,
            style: &style,
        };
        let chapter = Chapter {
            easel: Easel::new(canvas, &dir, &task.chapter_id, log),
            looker: Looker {
                client: vision_client([&self.verifier, &self.writer]),
                log,
                cancel,
            },
            log,
            cancel,
            subtasks,
            notes: notes_of(&feedback),
            attempts: AtomicU32::new(0),
        };
        progress(START_PROGRESS);
        self.draw_beats(&chapter, &beats_of(sheet, &targets), progress)
    }
}

pub struct FramesJobFactory {
    open_host: HostOpener<dyn StorybookHost>,
}

impl FramesJobFactory {
    pub fn new(open_host: HostOpener<dyn StorybookHost>) -> Self {
        Self { open_host }
    }
}

impl JobFactory for FramesJobFactory {
    fn kind(&self) -> &'static str {
        KIND_STORYBOOK_IMAGES
    }

    fn create(
        &self,
        session: &WorkspaceSession,
        owner: JobOwner,
        params: &serde_json::Value,
    ) -> PipelineResult<Box<dyn PipelineJob>> {
        let project_id = owner.require_project()?;
        let host = (self.open_host)(session);
        let projects = host
            .projects()
            .map_err(|error| PipelineError::invalid(error.detail))?;
        let dir = projects.dir().to_path_buf();
        let mut settings: FramesSettings = serde_json::from_value(params.clone())
            .map_err(|error| PipelineError::invalid(format!("params are malformed: {error}")))?;
        settings.max_attempts = settings.max_attempts.min(MAX_ATTEMPTS);
        Ok(Box::new(FramesJob {
            writer: AgentClient::new(host.settings(), WRITER_FEATURE, WRITER_LABEL),
            verifier: AgentClient::new(host.settings(), VERIFIER_FEATURE, VERIFIER_FEATURE),
            host,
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

fn requested_beats(task: &PipelineTask) -> Vec<u32> {
    task.subtasks
        .iter()
        .filter_map(|subtask| beat_no_of(&subtask.id))
        .collect()
}

fn beat_requests(targets: &[u32]) -> Vec<SubtaskRequest> {
    targets
        .iter()
        .map(|no| SubtaskRequest {
            id: beat_id(*no),
            label: beat_label(*no),
        })
        .collect()
}

fn validate_beats(task: &TaskRequest) -> PipelineResult<()> {
    match task
        .subtasks
        .iter()
        .find(|subtask| beat_no_of(&subtask.id).is_none())
    {
        Some(subtask) => Err(PipelineError::invalid(format!(
            "subtask {} of chapter {} is not a beat",
            subtask.id, task.chapter_id
        ))),
        None => Ok(()),
    }
}

fn beat_no(issue: &PipelineIssue) -> Option<u32> {
    issue
        .target
        .as_deref()?
        .strip_prefix(BEAT_PREFIX)?
        .parse()
        .ok()
}

fn beats_of(sheet: BeatSheet, targets: &[u32]) -> Vec<(String, Beat)> {
    sheet
        .beats
        .into_iter()
        .filter(|beat| targets.contains(&beat.no))
        .map(|beat| (beat_id(beat.no), beat))
        .collect()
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

fn draw_progress(done: usize, total: usize) -> u8 {
    let span = usize::from(SAVE_PROGRESS - START_PROGRESS);
    let step = span * done / total.max(1);
    START_PROGRESS + u8::try_from(step).unwrap_or(0)
}

fn log_verdict(log: &TaskLog, no: u32, checks: &[PipelineCheck], attempt: u32, last: bool) {
    if passed(checks) {
        log.level(
            LogLevel::Ok,
            &format!("beat {no} check passed after {attempt} attempts"),
        );
    } else if last {
        log.level(
            LogLevel::Warn,
            &format!("beat {no} check did not pass after {attempt} attempts, kept for review"),
        );
    } else {
        log.level(
            LogLevel::Warn,
            &format!(
                "beat {no} check did not pass, redrawing (attempt {})",
                attempt + 1
            ),
        );
    }
}

fn report(log: &TaskLog, images: usize, checks: &[PipelineCheck], attempts: u32) {
    let summary = format!("{images} images");
    if passed(checks) {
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
}
