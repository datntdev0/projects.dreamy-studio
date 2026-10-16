pub mod sheet;
pub mod verify;

use crate::features::assistant::catalog::STORYBOOK_SKILL;
use crate::features::pipeline::agent::AgentClient;
use crate::features::pipeline::job::HostOpener;
use crate::features::pipeline::job::JobFactory;
use crate::features::pipeline::job::PipelineJob;
use crate::features::pipeline::job::TaskOutcome;
use crate::features::pipeline::jobs::review::Reviewer;
use crate::features::pipeline::jobs::review::Revision;
use crate::features::pipeline::jobs::review::SAVE_PROGRESS;
use crate::features::pipeline::jobs::review::ask_json;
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
use crate::features::pipeline::jobs::storybook::beats::sheet::BeatSource;
use crate::features::pipeline::jobs::storybook::beats::sheet::PromptInput;
use crate::features::pipeline::jobs::storybook::beats::sheet::SourceQuery;
use crate::features::pipeline::jobs::storybook::beats::sheet::beats_prompt;
use crate::features::pipeline::jobs::storybook::beats::sheet::load_source;
use crate::features::pipeline::jobs::storybook::beats::sheet::seconds_of;
use crate::features::pipeline::jobs::storybook::beats::verify::Verification;
use crate::features::pipeline::jobs::storybook::beats::verify::verify;
use crate::features::pipeline::log::TaskLog;
use crate::features::pipeline::models::JobOwner;
use crate::features::pipeline::models::LogLevel;
use crate::features::pipeline::models::PipelineCheck;
use crate::features::pipeline::models::PipelineError;
use crate::features::pipeline::models::PipelineIssue;
use crate::features::pipeline::models::PipelineResult;
use crate::features::pipeline::models::PipelineTask;
use crate::features::pipeline::models::RunPhase;
use crate::features::pipeline::models::TaskRequest;
use crate::features::pipeline::subtask::Subtasks;
use crate::features::production::storybook::beats::build_sheet;
use crate::features::production::storybook::files::StorybookFiles;
use crate::features::production::storybook::models::Beat;
use crate::features::production::storybook::models::BeatDraft;
use crate::features::production::storybook::models::BeatSheet;
use crate::features::settings::skills::skill_content;
use crate::features::workspace::session::WorkspaceSession;
use serde::Deserialize;
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;

pub const KIND_STORYBOOK_BEATS: &str = "storybookBeats";
const SCOPE: &str = "storybook";
const WRITER_FEATURE: &str = "assistant";
const WRITER_LABEL: &str = "pipeline";
const VERIFIER_FEATURE: &str = "verifier";
const MAX_ATTEMPTS: u32 = 5;
const BEAT_RANGE: (u32, u32) = (4, 60);
const PURPOSE: &str = "storybook beats";
const INVALID_SHEET: &str = "no valid beat range";
const SOURCE_PROGRESS: u8 = 5;
const WRITE_PROGRESS: u8 = 10;

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BeatsSettings {
    pub beat_seconds: u32,
    pub max_attempts: u32,
}

#[derive(Debug, Deserialize)]
struct Reply {
    #[serde(default)]
    beats: Vec<BeatDraft>,
}

struct Attempt<'a> {
    chapter_id: &'a str,
    skill: &'a str,
    source: &'a BeatSource,
    log: &'a TaskLog,
    cancel: &'a AtomicBool,
}

struct Written {
    sheet: Option<BeatSheet>,
    checks: Vec<PipelineCheck>,
    attempts: u32,
}

pub struct BeatsJob {
    host: Arc<dyn StorybookHost>,
    dir: PathBuf,
    project_id: i64,
    settings: BeatsSettings,
    writer: AgentClient,
    verifier: AgentClient,
    revisions: HashMap<String, Revision>,
}

impl BeatsJob {
    fn load(&self, chapter_id: &str) -> Result<BeatSource, TaskOutcome> {
        let sources = self.host.sources().map_err(TaskOutcome::Failed)?;
        load_source(SourceQuery {
            sources: &sources,
            projects: self.host.projects().map_err(failed)?,
            project_id: self.project_id,
            chapter_id,
        })
        .map_err(TaskOutcome::Failed)
    }

    fn feedback_of(&self, chapter_id: &str) -> Vec<PipelineIssue> {
        self.revisions
            .get(chapter_id)
            .map(|revision| revision.feedback.clone())
            .unwrap_or_default()
    }

    fn draft(
        &self,
        context: &Attempt,
        feedback: &[PipelineIssue],
        previous: &[Beat],
    ) -> Result<Option<BeatSheet>, TaskOutcome> {
        let prompt = beats_prompt(&PromptInput {
            skill: context.skill,
            source: context.source,
            beat_seconds: self.settings.beat_seconds,
            feedback,
            previous,
        });
        let reply: Reply = ask_json(&self.writer, PURPOSE, &prompt, context.log, context.cancel)?;
        check_cancel(context.cancel)?;
        Ok(build_sheet(
            context.chapter_id,
            self.settings.beat_seconds,
            &context.source.timing,
            reply.beats,
            &context.source.previous,
        ))
    }

    fn checks_of(&self, context: &Attempt, sheet: Option<&BeatSheet>) -> Vec<PipelineCheck> {
        let target = Verification {
            sheet,
            source: context.source,
            beat_seconds: self.settings.beat_seconds,
        };
        let reviewer = Reviewer {
            client: &self.verifier,
            log: context.log,
            cancel: context.cancel,
        };
        verify(&target, &reviewer)
    }

    fn write_verified(
        &self,
        context: &Attempt,
        progress: &dyn Fn(u8),
        subtasks: &Subtasks,
    ) -> Result<Written, TaskOutcome> {
        subtasks.step_phase(RunPhase::Generating);
        progress(WRITE_PROGRESS);
        let mut feedback = self.feedback_of(context.chapter_id);
        if !feedback.is_empty() {
            context.log.line(&format!(
                "rerun with {} comments from the previous run",
                feedback.len()
            ));
        }
        let mut sheet = self.draft(context, &feedback, &context.source.previous)?;
        let mut attempt = 1;
        loop {
            check_cancel(context.cancel)?;
            context.log.line(&format!(
                "attempt {attempt}: {}",
                sheet_line(sheet.as_ref())
            ));
            progress(attempt_progress(attempt));
            subtasks.step_phase(RunPhase::Verifying);
            let checks = self.checks_of(context, sheet.as_ref());
            log_checks(context.log, &checks);
            check_cancel(context.cancel)?;
            if passed(&checks) || attempt > self.settings.max_attempts {
                return Ok(Written {
                    sheet,
                    checks,
                    attempts: attempt,
                });
            }
            context.log.level(
                LogLevel::Warn,
                &format!("verify did not pass, rewriting (attempt {})", attempt + 1),
            );
            feedback = failed_issues(&checks);
            let previous = sheet.map(|sheet| sheet.beats).unwrap_or_default();
            subtasks.step_phase(RunPhase::Generating);
            sheet = self.draft(context, &feedback, &previous)?;
            attempt += 1;
        }
    }

    fn save(&self, context: &Attempt, sheet: BeatSheet) -> Result<(), TaskOutcome> {
        StorybookFiles::new(&context.source.dir)
            .update_sheet(context.chapter_id, |stored| {
                *stored = sheet;
                Ok(())
            })
            .map_err(failed)?;
        self.host.storybook_changed(self.project_id);
        Ok(())
    }
}

impl PipelineJob for BeatsJob {
    fn kind(&self) -> &'static str {
        KIND_STORYBOOK_BEATS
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
        let source = self.load(&task.chapter_id)?;
        progress(SOURCE_PROGRESS);
        log.line(&format!(
            "splitting {} voiced blocks ({:.1}s) into beats of about {}s",
            source.timing.blocks.len(),
            seconds_of(source.timing.total_ms),
            self.settings.beat_seconds
        ));
        let skill = skill_content(&self.host.settings().data_dir(), STORYBOOK_SKILL);
        let context = Attempt {
            chapter_id: &task.chapter_id,
            skill: &skill,
            source: &source,
            log,
            cancel,
        };
        let written = self.write_verified(&context, progress, subtasks)?;
        let sheet = written
            .sheet
            .ok_or_else(|| TaskOutcome::Failed(INVALID_SHEET.to_string()))?;
        let summary = summary_of(&sheet);
        progress(SAVE_PROGRESS);
        self.save(&context, sheet)?;
        report(log, &summary, written.checks, written.attempts);
        Ok(())
    }
}

pub struct BeatsJobFactory {
    open_host: HostOpener<dyn StorybookHost>,
}

impl BeatsJobFactory {
    pub fn new(open_host: HostOpener<dyn StorybookHost>) -> Self {
        Self { open_host }
    }
}

impl JobFactory for BeatsJobFactory {
    fn kind(&self) -> &'static str {
        KIND_STORYBOOK_BEATS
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
        let settings: BeatsSettings = serde_json::from_value(params.clone())
            .map_err(|error| PipelineError::invalid(format!("params are malformed: {error}")))?;
        let settings = BeatsSettings {
            beat_seconds: settings.beat_seconds.clamp(BEAT_RANGE.0, BEAT_RANGE.1),
            max_attempts: settings.max_attempts.min(MAX_ATTEMPTS),
        };
        Ok(Box::new(BeatsJob {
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

fn sheet_line(sheet: Option<&BeatSheet>) -> String {
    sheet.map_or_else(
        || "the writer returned no valid beat".to_string(),
        |sheet| format!("the writer returned {}", summary_of(sheet)),
    )
}

fn summary_of(sheet: &BeatSheet) -> String {
    let seconds = seconds_of(sheet.total_ms);
    let count = sheet.beats.len().max(1);
    format!(
        "{} beats, {:.1}s on average",
        sheet.beats.len(),
        seconds / count as f64
    )
}

fn report(log: &TaskLog, summary: &str, checks: Vec<PipelineCheck>, attempts: u32) {
    if passed(&checks) {
        log.level(
            LogLevel::Ok,
            &format!("verify passed after {attempts} attempts, saved: {summary}"),
        );
        log.set_result(summary);
    } else {
        let note = format!("verify did not pass after {attempts} attempts");
        log.level(
            LogLevel::Warn,
            &format!("{note}, saved for review: {summary}"),
        );
        log.set_result(&format!("{summary} · {note}"));
    }
    log.set_checks(checks, attempts);
}
