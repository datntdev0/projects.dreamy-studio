pub mod apply;
pub mod batch;
pub mod verify;

use crate::features::pipeline::agent::AgentClient;
use crate::features::pipeline::job::JobFactory;
use crate::features::pipeline::job::PipelineJob;
use crate::features::pipeline::job::TaskOutcome;
use crate::features::pipeline::jobs::lookbook::apply::DescriptionReference;
use crate::features::pipeline::jobs::lookbook::apply::PromptInput;
use crate::features::pipeline::jobs::lookbook::apply::Reply;
use crate::features::pipeline::jobs::lookbook::apply::apply_reply;
use crate::features::pipeline::jobs::lookbook::apply::create_prompt;
use crate::features::pipeline::jobs::lookbook::apply::is_wanted;
use crate::features::pipeline::jobs::lookbook::apply::refine_prompt;
use crate::features::pipeline::jobs::lookbook::batch::Batch;
use crate::features::pipeline::jobs::lookbook::batch::BatchQuery;
use crate::features::pipeline::jobs::lookbook::batch::REF_PREFIX;
use crate::features::pipeline::jobs::lookbook::batch::kind_name;
use crate::features::pipeline::jobs::lookbook::batch::load_batch;
use crate::features::pipeline::jobs::lookbook::verify::Verification;
use crate::features::pipeline::jobs::lookbook::verify::verify;
use crate::features::pipeline::jobs::review::Reviewer;
use crate::features::pipeline::jobs::review::SAVE_PROGRESS;
use crate::features::pipeline::jobs::review::attempt_progress;
use crate::features::pipeline::jobs::review::check_cancel;
use crate::features::pipeline::jobs::review::client_outcome;
use crate::features::pipeline::jobs::review::failed;
use crate::features::pipeline::jobs::review::failed_issues;
use crate::features::pipeline::jobs::review::ignore_progress;
use crate::features::pipeline::jobs::review::log_checks;
use crate::features::pipeline::jobs::review::parse_reply;
use crate::features::pipeline::jobs::review::passed;
use crate::features::pipeline::jobs::script::draft::Revision;
use crate::features::pipeline::jobs::script::source::chapter_ids;
use crate::features::pipeline::jobs::script::source::project_of;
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
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::preproduction::lookbook::service::LookbookWorkspace;
use crate::features::project::service::ProjectWorkspace;
use crate::features::settings::prompts::styles::project_art_style;
use crate::features::settings::repository::SettingsRepository;
use crate::features::workspace::session::WorkspaceSession;
use crate::mcp::sources::Sources;
use crate::models::error::AppResult;
use serde::Deserialize;
use serde::Serialize;
use serde::de::DeserializeOwned;
use std::collections::BTreeMap;
use std::collections::HashMap;
use std::path::Path;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;

pub const KIND_LOOKBOOK_DESCRIPTION: &str = "lookbookDescription";
const SCOPE: &str = "lookbook";
const WRITER_FEATURE: &str = "workflow";
const VERIFIER_FEATURE: &str = "verifier";
const MAX_ATTEMPTS: u32 = 5;
const PURPOSE: &str = "lookbook description";
const RETRY_NOTE: &str = "Your previous reply was not valid JSON. Reply with ONLY the JSON object.";
const EMPTY_SOURCE: &str = "the source chapters have no paragraphs";
const NO_KINDS: &str = "a lookbook description run needs at least one lookbook kind";
const VARIANT_SEPARATOR: char = '/';
const SOURCE_PROGRESS: u8 = 5;
const WRITE_PROGRESS: u8 = 10;

pub trait LookbookHost: Send + Sync {
    fn projects(&self) -> AppResult<ProjectWorkspace>;
    fn sources(&self) -> Result<Sources, String>;
    fn settings(&self) -> SettingsRepository;
    fn lookbook_changed(&self, project_id: i64);
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DescriptionSettings {
    pub kinds: Vec<LookbookKind>,
    pub batches: BTreeMap<String, Vec<String>>,
    pub max_attempts: u32,
}

pub struct DescriptionJob {
    host: Arc<dyn LookbookHost>,
    dir: PathBuf,
    project_id: i64,
    settings: DescriptionSettings,
    writer: AgentClient,
    verifier: AgentClient,
    revisions: HashMap<String, Revision>,
}

struct Attempt<'a> {
    batch: &'a Batch,
    workspace: &'a LookbookWorkspace,
    log: &'a TaskLog,
    cancel: &'a AtomicBool,
}

struct Rewrite<'a> {
    feedback: &'a [PipelineIssue],
    targets: Vec<String>,
}

impl DescriptionJob {
    fn kinds(&self) -> &[LookbookKind] {
        &self.settings.kinds
    }

    fn chapter_ids_of(&self, task: &PipelineTask) -> Vec<String> {
        self.settings
            .batches
            .get(&task.chapter_id)
            .filter(|ids| !ids.is_empty())
            .cloned()
            .unwrap_or_else(|| vec![task.chapter_id.clone()])
    }

    fn feedback_of(&self, task: &PipelineTask) -> Vec<PipelineIssue> {
        self.revisions
            .get(&task.chapter_id)
            .map(|revision| revision.feedback.clone())
            .unwrap_or_default()
    }

    fn workspace(&self) -> Result<LookbookWorkspace, TaskOutcome> {
        Ok(LookbookWorkspace::new(
            self.host.projects().map_err(failed)?,
        ))
    }

    fn art_style(&self) -> Result<String, TaskOutcome> {
        let projects = self.host.projects().map_err(failed)?;
        let style = project_art_style(projects, self.project_id).map_err(failed)?;
        Ok(style.text)
    }

    fn load(&self, task: &PipelineTask) -> Result<Batch, TaskOutcome> {
        let sources = self.host.sources().map_err(TaskOutcome::Failed)?;
        let project = project_of(&sources, self.project_id).map_err(TaskOutcome::Failed)?;
        let art_style = self.art_style()?;
        let chapter_ids = self.chapter_ids_of(task);
        load_batch(&BatchQuery {
            sources: &sources,
            project: &project,
            chapter_ids: &chapter_ids,
            art_style: &art_style,
        })
        .map_err(TaskOutcome::Failed)
    }

    fn book(&self, workspace: &LookbookWorkspace) -> Result<LookbookBook, TaskOutcome> {
        Ok(workspace
            .get(self.project_id)
            .map_err(failed)?
            .unwrap_or_default())
    }

    fn ask<T: DeserializeOwned>(
        &self,
        prompt: &str,
        log: &TaskLog,
        cancel: &AtomicBool,
    ) -> Result<T, TaskOutcome> {
        let text = self
            .writer
            .complete(PURPOSE, prompt.to_string(), log, &ignore_progress, cancel)
            .map_err(client_outcome)?;
        if let Ok(value) = parse_reply(&text) {
            return Ok(value);
        }
        log.level(LogLevel::Warn, "the reply is not valid JSON, asking again");
        let retry = self
            .writer
            .complete(
                PURPOSE,
                format!("{prompt}\n\n{RETRY_NOTE}"),
                log,
                &ignore_progress,
                cancel,
            )
            .map_err(client_outcome)?;
        parse_reply(&retry).map_err(|error| TaskOutcome::Failed(format!("{PURPOSE}: {error}")))
    }

    fn create(
        &self,
        context: &Attempt,
        feedback: &[PipelineIssue],
    ) -> Result<DescriptionReference, TaskOutcome> {
        let book = self.book(context.workspace)?;
        let entries: Vec<&LookbookEntry> = book
            .entries
            .iter()
            .filter(|entry| self.kinds().contains(&entry.kind))
            .collect();
        let prompt = create_prompt(&PromptInput {
            batch: context.batch,
            kinds: self.kinds(),
            feedback,
            entries,
        });
        let mut reply: Reply = self.ask(&prompt, context.log, context.cancel)?;
        check_cancel(context.cancel)?;
        let reference = context
            .workspace
            .update(self.project_id, |book| {
                reply.keep_kinds(book, self.kinds());
                Ok(apply_reply(book, context.batch, reply, false))
            })
            .map_err(failed)?;
        self.host.lookbook_changed(self.project_id);
        Ok(reference)
    }

    fn refine(
        &self,
        context: &Attempt,
        rewrite: &Rewrite,
    ) -> Result<DescriptionReference, TaskOutcome> {
        let book = self.book(context.workspace)?;
        let entries: Vec<&LookbookEntry> = book
            .entries
            .iter()
            .filter(|entry| rewrite.targets.contains(&entry.id))
            .collect();
        let prompt = refine_prompt(&PromptInput {
            batch: context.batch,
            kinds: self.kinds(),
            feedback: rewrite.feedback,
            entries,
        });
        let reply: Reply = self.ask(&prompt, context.log, context.cancel)?;
        check_cancel(context.cancel)?;
        let revision = reply.only_updates_of(&rewrite.targets);
        let mut reference = context
            .workspace
            .update(self.project_id, |book| {
                Ok(apply_reply(book, context.batch, revision, true))
            })
            .map_err(failed)?;
        for id in &rewrite.targets {
            reference.touch(id);
        }
        self.host.lookbook_changed(self.project_id);
        Ok(reference)
    }

    fn rewrite(
        &self,
        context: &Attempt,
        feedback: &[PipelineIssue],
        reference: &DescriptionReference,
    ) -> Result<DescriptionReference, TaskOutcome> {
        let book = self.book(context.workspace)?;
        let targets = refine_targets(&book, feedback, reference, self.kinds());
        if targets.is_empty() {
            return self.create(context, feedback);
        }
        context
            .log
            .line(&format!("rewriting {} entries", targets.len()));
        self.refine(context, &Rewrite { feedback, targets })
    }

    fn first_write(
        &self,
        context: &Attempt,
        feedback: &[PipelineIssue],
    ) -> Result<DescriptionReference, TaskOutcome> {
        if feedback.is_empty() {
            return self.create(context, feedback);
        }
        context.log.line(&format!(
            "rerun with {} comments from the previous run",
            feedback.len()
        ));
        self.rewrite(context, feedback, &DescriptionReference::default())
    }

    fn checks_of(
        &self,
        context: &Attempt,
        book: &LookbookBook,
        reference: &DescriptionReference,
    ) -> Vec<PipelineCheck> {
        let target = Verification {
            book,
            batch: context.batch,
            reference,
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
        feedback: &[PipelineIssue],
        progress: &dyn Fn(u8),
    ) -> Result<(), TaskOutcome> {
        progress(WRITE_PROGRESS);
        let mut reference = self.first_write(context, feedback)?;
        let mut attempt = 1;
        loop {
            check_cancel(context.cancel)?;
            let book = self.book(context.workspace)?;
            reference.retain_in(&book);
            context.log.line(&format!(
                "attempt {attempt}: {} new entries, {} updated entries",
                reference.created.len(),
                reference.updated.len()
            ));
            progress(attempt_progress(attempt));
            let mut checks = self.checks_of(context, &book, &reference);
            log_checks(context.log, &checks);
            check_cancel(context.cancel)?;
            if passed(&checks) || attempt > self.settings.max_attempts {
                progress(SAVE_PROGRESS);
                label_issues(&book, &mut checks);
                report(context.log, &reference, checks, attempt);
                return Ok(());
            }
            context.log.level(
                LogLevel::Warn,
                &format!("verify did not pass, rewriting (attempt {})", attempt + 1),
            );
            let issues = failed_issues(&checks);
            let rewritten = self.rewrite(context, &issues, &reference)?;
            reference.merge(rewritten);
            attempt += 1;
        }
    }
}

impl PipelineJob for DescriptionJob {
    fn kind(&self) -> &'static str {
        KIND_LOOKBOOK_DESCRIPTION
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
        serde_json::to_value(&self.settings).unwrap_or_default()
    }

    fn validate(&self, tasks: &[TaskRequest]) -> PipelineResult<()> {
        if self.settings.kinds.is_empty() {
            return Err(PipelineError::invalid(NO_KINDS));
        }
        let sources = self.host.sources().map_err(PipelineError::invalid)?;
        let project = project_of(&sources, self.project_id).map_err(PipelineError::invalid)?;
        let known = chapter_ids(&sources, &project).map_err(PipelineError::invalid)?;
        let batched = self.settings.batches.values().flatten();
        let requested = tasks.iter().map(|task| &task.chapter_id).chain(batched);
        for chapter_id in requested {
            if !known.contains(chapter_id) {
                return Err(PipelineError::not_found(format!(
                    "chapter {chapter_id} does not exist in project {}",
                    self.project_id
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
        let batch = self.load(task)?;
        progress(SOURCE_PROGRESS);
        if batch.chapters.is_empty() {
            log.level(LogLevel::Warn, EMPTY_SOURCE);
            log.set_result(EMPTY_SOURCE);
            return Ok(());
        }
        log.line(&format!(
            "describing {} chapters, kinds {}",
            batch.chapters.len(),
            kind_list(self.kinds())
        ));
        let workspace = self.workspace()?;
        let context = Attempt {
            batch: &batch,
            workspace: &workspace,
            log,
            cancel,
        };
        self.write_verified(&context, &self.feedback_of(task), progress)
    }
}

pub struct DescriptionJobFactory {
    host: Arc<dyn LookbookHost>,
}

impl DescriptionJobFactory {
    pub fn new(host: Arc<dyn LookbookHost>) -> Self {
        Self { host }
    }
}

impl JobFactory for DescriptionJobFactory {
    fn kind(&self) -> &'static str {
        KIND_LOOKBOOK_DESCRIPTION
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
        let mut settings: DescriptionSettings = serde_json::from_value(params.clone())
            .map_err(|error| PipelineError::invalid(format!("params are malformed: {error}")))?;
        settings.kinds.sort();
        settings.kinds.dedup();
        settings.max_attempts = settings.max_attempts.min(MAX_ATTEMPTS);
        Ok(Box::new(DescriptionJob {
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

fn revisions_of(params: &serde_json::Value) -> PipelineResult<HashMap<String, Revision>> {
    match params.get("revise") {
        None | Some(serde_json::Value::Null) => Ok(HashMap::new()),
        Some(raw) => serde_json::from_value(raw.clone())
            .map_err(|error| PipelineError::invalid(format!("revise is malformed: {error}"))),
    }
}

fn refine_targets(
    book: &LookbookBook,
    feedback: &[PipelineIssue],
    reference: &DescriptionReference,
    kinds: &[LookbookKind],
) -> Vec<String> {
    let mut marked: Vec<String> = Vec::new();
    for id in feedback.iter().filter_map(entry_target) {
        if is_wanted(book, id, kinds) && !marked.iter().any(|known| known == id) {
            marked.push(id.to_string());
        }
    }
    if !marked.is_empty() {
        return marked;
    }
    reference
        .touched()
        .filter(|id| is_wanted(book, id, kinds))
        .cloned()
        .collect()
}

fn entry_target(issue: &PipelineIssue) -> Option<&str> {
    let target = issue.target.as_deref()?.strip_prefix(REF_PREFIX)?;
    target.split(VARIANT_SEPARATOR).next()
}

fn label_issues(book: &LookbookBook, checks: &mut [PipelineCheck]) {
    checks
        .iter_mut()
        .flat_map(|check| check.issues.iter_mut())
        .for_each(|issue| issue.label = entry_label(book, issue));
}

fn entry_label(book: &LookbookBook, issue: &PipelineIssue) -> Option<String> {
    let id = entry_target(issue)?;
    book.entries
        .iter()
        .find(|entry| entry.id == id)
        .map(|entry| entry.name.clone())
}

fn report(
    log: &TaskLog,
    reference: &DescriptionReference,
    checks: Vec<PipelineCheck>,
    attempts: u32,
) {
    let summary = format!(
        "{} new entries, {} updated entries",
        reference.created.len(),
        reference.updated.len()
    );
    if passed(&checks) {
        log.level(
            LogLevel::Ok,
            &format!("verify passed after {attempts} attempts, saved: {summary}"),
        );
        log.set_result(&summary);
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

fn kind_list(kinds: &[LookbookKind]) -> String {
    kinds
        .iter()
        .map(|kind| kind_name(*kind))
        .collect::<Vec<_>>()
        .join(", ")
}
