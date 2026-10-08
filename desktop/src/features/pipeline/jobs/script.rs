pub mod draft;
pub mod source;
pub mod verify;

use crate::features::pipeline::agent::AgentClient;
use crate::features::pipeline::agent::ClientError;
use crate::features::pipeline::agent::Turn;
use crate::features::pipeline::job::JobFactory;
use crate::features::pipeline::job::PipelineJob;
use crate::features::pipeline::job::TaskOutcome;
use crate::features::pipeline::jobs::script::draft::BLOCK_TARGET_PREFIX;
use crate::features::pipeline::jobs::script::draft::Draft;
use crate::features::pipeline::jobs::script::draft::Revision;
use crate::features::pipeline::jobs::script::draft::ScriptSettings;
use crate::features::pipeline::jobs::script::draft::Voicing;
use crate::features::pipeline::jobs::script::draft::chapter_draft;
use crate::features::pipeline::jobs::script::draft::retry_prompt;
use crate::features::pipeline::jobs::script::draft::script_prompt;
use crate::features::pipeline::jobs::script::source::ChapterSource;
use crate::features::pipeline::jobs::script::source::chapter_ids;
use crate::features::pipeline::jobs::script::source::chapter_source;
use crate::features::pipeline::jobs::script::source::project_of;
use crate::features::pipeline::jobs::script::verify::Reviewer;
use crate::features::pipeline::jobs::script::verify::Verification;
use crate::features::pipeline::jobs::script::verify::failed_issues;
use crate::features::pipeline::jobs::script::verify::is_app_note;
use crate::features::pipeline::jobs::script::verify::passed;
use crate::features::pipeline::jobs::script::verify::verify;
use crate::features::pipeline::log::TaskLog;
use crate::features::pipeline::models::CheckLayer;
use crate::features::pipeline::models::JobOwner;
use crate::features::pipeline::models::LogLevel;
use crate::features::pipeline::models::PipelineCheck;
use crate::features::pipeline::models::PipelineError;
use crate::features::pipeline::models::PipelineIssue;
use crate::features::pipeline::models::PipelineResult;
use crate::features::pipeline::models::PipelineTask;
use crate::features::pipeline::models::TaskRequest;
use crate::features::preproduction::scripting::apply::script_unit;
use crate::features::preproduction::scripting::apply::stored_script;
use crate::features::preproduction::scripting::candidates::Candidate;
use crate::features::preproduction::scripting::candidates::chapter_candidates;
use crate::features::preproduction::scripting::commit::ChapterDraft;
use crate::features::preproduction::scripting::models::Script;
use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::preproduction::scripting::models::ScriptConfig;
use crate::features::preproduction::scripting::review::spoken_words;
use crate::features::preproduction::scripting::service::ScriptingWorkspace;
use crate::features::project::models::ProjectSummary;
use crate::features::project::service::ProjectWorkspace;
use crate::features::settings::repository::SettingsRepository;
use crate::features::settings::skills::scripting_rules;
use crate::features::workspace::session::WorkspaceSession;
use crate::mcp::sources::Sources;
use crate::mcp::sources::knowledge_lang;
use crate::mcp::sources::project_cast;
use crate::models::error::AppResult;
use serde::de::DeserializeOwned;
use std::collections::BTreeMap;
use std::collections::HashMap;
use std::path::Path;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::Ordering;

pub const KIND_SCRIPT: &str = "script";
const SCOPE: &str = "script";
const WRITER_FEATURE: &str = "workflow";
const VERIFIER_FEATURE: &str = "verifier";
const MAX_ATTEMPTS: u32 = 5;
const VERIFY_PROGRESS: u8 = 60;
const ATTEMPT_PROGRESS: u8 = 8;
const PURPOSE: &str = "chapter script";
const EMPTY_SOURCE: &str = "the source chapter has no paragraphs";
const RETRY_NOTE: &str = "Your previous reply was not valid JSON. Reply with ONLY the JSON object.";
const FENCE: &str = "```";
const NO_JSON: &str = "the reply has no JSON";
const BLOCK_TYPES: [&str; 5] = ["heading", "narration", "dialogue", "pause", "note"];
const SOURCE_PROGRESS: u8 = 5;
const WRITE_PROGRESS: u8 = 10;
const SAVE_PROGRESS: u8 = 95;

pub trait ScriptHost: Send + Sync {
    fn projects(&self) -> AppResult<ProjectWorkspace>;
    fn sources(&self) -> Result<Sources, String>;
    fn settings(&self) -> SettingsRepository;
    fn scripting_changed(&self, project_id: i64);
}

pub struct ScriptJob {
    host: Arc<dyn ScriptHost>,
    dir: PathBuf,
    project_id: i64,
    settings: ScriptSettings,
    writer: AgentClient,
    verifier: AgentClient,
    revisions: HashMap<String, Revision>,
}

struct Reply {
    draft: Draft,
    session: String,
}

struct Written {
    draft: ChapterDraft,
    checks: Vec<PipelineCheck>,
    attempts: u32,
    session: String,
}

struct Attempt<'a> {
    chapter_id: &'a str,
    chapter: &'a ChapterSource,
    script: &'a Script,
    candidates: &'a [Candidate],
    rules: &'a str,
}

impl ScriptJob {
    fn sources(&self) -> Result<Sources, TaskOutcome> {
        self.host.sources().map_err(TaskOutcome::Failed)
    }

    fn workspace(&self) -> Result<ScriptingWorkspace, TaskOutcome> {
        let projects = self.host.projects().map_err(failed)?;
        Ok(ScriptingWorkspace::new(projects))
    }

    fn ensure_script(&self, sources: &Sources) -> Result<Script, TaskOutcome> {
        let script = Script {
            cfg: audiobook_config(),
            ..Script::default()
        };
        self.workspace()?
            .create_if_missing(self.project_id, script)
            .map_err(failed)?;
        stored_script(sources.details.as_ref(), self.project_id).map_err(TaskOutcome::Failed)
    }

    fn candidates(
        &self,
        sources: &Sources,
        project: &ProjectSummary,
        script: &Script,
        chapter: &ChapterSource,
    ) -> Result<Vec<Candidate>, TaskOutcome> {
        if self.settings.voicing == Voicing::Narrator {
            return Ok(Vec::new());
        }
        let knowledge = project
            .novel_id
            .map(|novel_id| sources.knowledge.get(novel_id, knowledge_lang(project)))
            .transpose()
            .map_err(TaskOutcome::Failed)?;
        Ok(chapter_candidates(
            &project_cast(script),
            knowledge.as_ref(),
            &chapter.text(),
        ))
    }

    fn open_turn(
        &self,
        prompt: &str,
        log: &TaskLog,
        cancel: &AtomicBool,
    ) -> Result<Reply, TaskOutcome> {
        let turn = self
            .writer
            .start(PURPOSE, prompt.to_string(), log, &ignore_progress, cancel)
            .map_err(client_outcome)?;
        self.parse_turn(turn, log, cancel)
    }

    fn follow_up(
        &self,
        session: &str,
        prompt: String,
        fallback: &str,
        log: &TaskLog,
        cancel: &AtomicBool,
    ) -> Result<Reply, TaskOutcome> {
        match self
            .writer
            .resume(PURPOSE, session, prompt, log, &ignore_progress, cancel)
        {
            Ok(turn) => self.parse_turn(turn, log, cancel),
            Err(ClientError::Cancelled) => Err(TaskOutcome::Cancelled),
            Err(ClientError::Failed(error)) => {
                log.level(
                    LogLevel::Warn,
                    &format!("cannot continue the writer session ({error}), starting a new one"),
                );
                self.open_turn(fallback, log, cancel)
            }
        }
    }

    fn parse_turn(
        &self,
        turn: Turn,
        log: &TaskLog,
        cancel: &AtomicBool,
    ) -> Result<Reply, TaskOutcome> {
        if let Ok(draft) = parse_reply(&turn.text) {
            return Ok(Reply {
                draft,
                session: turn.session,
            });
        }
        log.level(LogLevel::Warn, "the reply is not valid JSON, asking again");
        let retry = self
            .writer
            .resume(
                PURPOSE,
                &turn.session,
                RETRY_NOTE.to_string(),
                log,
                &ignore_progress,
                cancel,
            )
            .map_err(client_outcome)?;
        let draft = parse_reply(&retry.text)
            .map_err(|error| TaskOutcome::Failed(format!("{PURPOSE}: {error}")))?;
        Ok(Reply {
            draft,
            session: retry.session,
        })
    }

    fn checks_of(
        &self,
        draft: &ChapterDraft,
        context: &Attempt,
        log: &TaskLog,
        cancel: &AtomicBool,
    ) -> Vec<PipelineCheck> {
        let target = Verification {
            draft,
            chapter: context.chapter,
            settings: self.settings,
            types: &context.script.cfg.types,
        };
        let reviewer = Reviewer {
            client: &self.verifier,
            log,
            cancel,
        };
        verify(&target, &reviewer)
    }

    fn first_reply(
        &self,
        context: &Attempt,
        log: &TaskLog,
        cancel: &AtomicBool,
    ) -> Result<Reply, TaskOutcome> {
        let revision = self
            .revisions
            .get(context.chapter_id)
            .filter(|revision| !revision.feedback.is_empty());
        let Some(revision) = revision else {
            let prompt = script_prompt(
                context.rules,
                self.settings,
                context.chapter,
                context.candidates,
                &[],
            );
            return self.open_turn(&prompt, log, cancel);
        };
        log.line(&format!(
            "rerun with {} comments from the previous run",
            revision.feedback.len()
        ));
        let fallback = script_prompt(
            context.rules,
            self.settings,
            context.chapter,
            context.candidates,
            &revision.feedback,
        );
        if revision.session.is_empty() {
            return self.open_turn(&fallback, log, cancel);
        }
        let previous = previous_blocks(context.script, self.project_id, context.chapter_id);
        let retry = retry_prompt(&revision.feedback, &previous);
        self.follow_up(&revision.session, retry, &fallback, log, cancel)
    }

    fn write_verified(
        &self,
        context: &Attempt,
        log: &TaskLog,
        progress: &dyn Fn(u8),
        cancel: &AtomicBool,
    ) -> Result<Written, TaskOutcome> {
        progress(WRITE_PROGRESS);
        let mut reply = self.first_reply(context, log, cancel)?;
        let mut attempt = 1;
        loop {
            check_cancel(cancel)?;
            let draft = chapter_draft(reply.draft, context.candidates.to_vec(), self.settings);
            log.line(&format!(
                "attempt {attempt}: the writer returned {} blocks and {} new cast members",
                draft.blocks.len(),
                draft.new_cast.len()
            ));
            progress(attempt_progress(attempt));
            let checks = self.checks_of(&draft, context, log, cancel);
            log_checks(log, &checks);
            check_cancel(cancel)?;
            if passed(&checks) || attempt > self.settings.max_attempts {
                return Ok(Written {
                    draft,
                    checks,
                    attempts: attempt,
                    session: reply.session,
                });
            }
            let feedback = failed_issues(&checks);
            log.level(
                LogLevel::Warn,
                &format!("verify did not pass, rewriting (attempt {})", attempt + 1),
            );
            let fallback = script_prompt(
                context.rules,
                self.settings,
                context.chapter,
                context.candidates,
                &feedback,
            );
            let retry = retry_prompt(&feedback, &draft.blocks);
            reply = self.follow_up(&reply.session, retry, &fallback, log, cancel)?;
            attempt += 1;
        }
    }

    fn commit(
        &self,
        chapter_id: &str,
        draft: ChapterDraft,
    ) -> Result<BTreeMap<String, String>, TaskOutcome> {
        let saved = self
            .workspace()?
            .chapter_commit(self.project_id, chapter_id, draft)
            .map_err(failed)?;
        self.host.scripting_changed(self.project_id);
        Ok(saved.remap)
    }
}

impl PipelineJob for ScriptJob {
    fn kind(&self) -> &'static str {
        KIND_SCRIPT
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
    ) -> Result<(), TaskOutcome> {
        check_cancel(cancel)?;
        let sources = self.sources()?;
        let project = project_of(&sources, self.project_id).map_err(TaskOutcome::Failed)?;
        let script = self.ensure_script(&sources)?;
        let chapter =
            chapter_source(&sources, &project, &task.chapter_id).map_err(TaskOutcome::Failed)?;
        if chapter.paragraphs.is_empty() {
            return Err(TaskOutcome::Failed(EMPTY_SOURCE.to_string()));
        }
        progress(SOURCE_PROGRESS);
        log.line(&format!(
            "writing \"{}\": {} paragraphs",
            chapter.title,
            chapter.paragraphs.len()
        ));
        let candidates = self.candidates(&sources, &project, &script, &chapter)?;
        log.line(&format!(
            "voicing {}, {} cast candidates",
            self.settings.voicing.as_str(),
            candidates.len()
        ));
        let rules = scripting_rules(&self.host.settings().data_dir());
        let context = Attempt {
            chapter_id: &task.chapter_id,
            chapter: &chapter,
            script: &script,
            candidates: &candidates,
            rules: &rules,
        };
        let mut written = self.write_verified(&context, log, progress, cancel)?;
        let summary = summary_of(&written.draft);
        progress(SAVE_PROGRESS);
        let remap = self.commit(&task.chapter_id, written.draft)?;
        log.set_session(&written.session);
        remap_targets(&mut written.checks, &remap);
        if passed(&written.checks) {
            log.level(
                LogLevel::Ok,
                &format!(
                    "verify passed after {} attempts, saved: {summary}",
                    written.attempts
                ),
            );
            log.set_result(&summary);
        } else {
            let note = format!("verify did not pass after {} attempts", written.attempts);
            log.level(
                LogLevel::Warn,
                &format!("{note}, saved for review: {summary}"),
            );
            log.set_result(&format!("{summary} · {note}"));
        }
        log.set_checks(written.checks, written.attempts);
        Ok(())
    }
}

pub struct ScriptJobFactory {
    host: Arc<dyn ScriptHost>,
}

impl ScriptJobFactory {
    pub fn new(host: Arc<dyn ScriptHost>) -> Self {
        Self { host }
    }
}

impl JobFactory for ScriptJobFactory {
    fn kind(&self) -> &'static str {
        KIND_SCRIPT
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
        let settings: ScriptSettings = serde_json::from_value(params.clone())
            .map_err(|error| PipelineError::invalid(format!("params are malformed: {error}")))?;
        let settings = ScriptSettings {
            max_attempts: settings.max_attempts.min(MAX_ATTEMPTS),
            ..settings
        };
        Ok(Box::new(ScriptJob {
            writer: AgentClient::new(self.host.settings(), WRITER_FEATURE, WRITER_FEATURE),
            verifier: AgentClient::new(self.host.settings(), VERIFIER_FEATURE, VERIFIER_FEATURE),
            host: self.host.clone(),
            dir,
            project_id,
            settings,
            revisions: revisions_of(params)?,
        }))
    }
}

fn audiobook_config() -> ScriptConfig {
    ScriptConfig {
        preset: "audiobook".to_string(),
        unit: "chapter".to_string(),
        types: BLOCK_TYPES.iter().map(ToString::to_string).collect(),
        layout: "page".to_string(),
        source: true,
        speakers: true,
        ranges: false,
        free_units: false,
    }
}

fn summary_of(draft: &ChapterDraft) -> String {
    format!(
        "{} blocks, {} words",
        draft.blocks.len(),
        spoken_words(&draft.blocks)
    )
}

fn revisions_of(params: &serde_json::Value) -> PipelineResult<HashMap<String, Revision>> {
    match params.get("revise") {
        None | Some(serde_json::Value::Null) => Ok(HashMap::new()),
        Some(raw) => serde_json::from_value(raw.clone())
            .map_err(|error| PipelineError::invalid(format!("revise is malformed: {error}"))),
    }
}

fn previous_blocks(script: &Script, project_id: i64, chapter_id: &str) -> Vec<ScriptBlock> {
    script_unit(script, project_id, chapter_id)
        .ok()
        .and_then(|unit| unit.blocks)
        .unwrap_or_default()
}

fn attempt_progress(attempt: u32) -> u8 {
    let step = u8::try_from(attempt.saturating_sub(1)).unwrap_or(u8::MAX);
    VERIFY_PROGRESS
        .saturating_add(step.saturating_mul(ATTEMPT_PROGRESS))
        .min(SAVE_PROGRESS - 1)
}

fn log_checks(log: &TaskLog, checks: &[PipelineCheck]) {
    for check in checks {
        log.level(check_level(check), &check_line(check));
        for issue in &check.issues {
            log.level(issue_level(check, issue), &issue_line(issue));
        }
    }
}

fn check_level(check: &PipelineCheck) -> LogLevel {
    if check.pass {
        LogLevel::Ok
    } else {
        LogLevel::Warn
    }
}

fn issue_level(check: &PipelineCheck, issue: &PipelineIssue) -> LogLevel {
    if check.pass || is_app_note(&issue.code) {
        LogLevel::Info
    } else {
        LogLevel::Warn
    }
}

fn check_line(check: &PipelineCheck) -> String {
    let layer = match check.layer {
        CheckLayer::Code => "code check",
        CheckLayer::Llm => "verifier review",
    };
    let verdict = if check.pass { "passed" } else { "failed" };
    match check.score {
        Some(score) => format!(
            "{layer} {verdict}, score {score:.2}, {} issues",
            check.issues.len()
        ),
        None => format!("{layer} {verdict}, {} issues", check.issues.len()),
    }
}

fn issue_line(issue: &PipelineIssue) -> String {
    match issue.label.as_deref().or(issue.target.as_deref()) {
        Some(target) => format!("[{target}] {}", issue.message),
        None => issue.message.clone(),
    }
}

fn remap_targets(checks: &mut [PipelineCheck], remap: &BTreeMap<String, String>) {
    checks
        .iter_mut()
        .flat_map(|check| check.issues.iter_mut())
        .for_each(|issue| remap_target(issue, remap));
}

fn remap_target(issue: &mut PipelineIssue, remap: &BTreeMap<String, String>) {
    let real = issue
        .target
        .as_deref()
        .and_then(|target| target.strip_prefix(BLOCK_TARGET_PREFIX))
        .and_then(|id| remap.get(id));
    if let Some(real) = real {
        issue.target = Some(format!("{BLOCK_TARGET_PREFIX}{real}"));
    }
}

pub(crate) fn parse_reply<T: DeserializeOwned>(text: &str) -> Result<T, String> {
    let body = unfenced(text);
    let start = body.find(['{', '[']).ok_or(NO_JSON)?;
    serde_json::Deserializer::from_str(&body[start..])
        .into_iter::<T>()
        .next()
        .ok_or(NO_JSON)?
        .map_err(|error| format!("the reply is not valid JSON: {error}"))
}

fn unfenced(text: &str) -> &str {
    let Some(open) = text.find(FENCE) else {
        return text;
    };
    let rest = &text[open + FENCE.len()..];
    let body = rest.find('\n').map_or(rest, |line| &rest[line + 1..]);
    body.find(FENCE).map_or(body, |close| &body[..close])
}

fn check_cancel(cancel: &AtomicBool) -> Result<(), TaskOutcome> {
    if cancel.load(Ordering::SeqCst) {
        Err(TaskOutcome::Cancelled)
    } else {
        Ok(())
    }
}

fn client_outcome(error: ClientError) -> TaskOutcome {
    match error {
        ClientError::Cancelled => TaskOutcome::Cancelled,
        ClientError::Failed(message) => TaskOutcome::Failed(message),
    }
}

fn failed(error: impl std::fmt::Display) -> TaskOutcome {
    TaskOutcome::Failed(error.to_string())
}

fn ignore_progress(_: u8) {}
