use crate::features::pipeline::agent::AgentClient;
use crate::features::pipeline::job::HostOpener;
use crate::features::pipeline::job::JobFactory;
use crate::features::pipeline::job::PipelineJob;
use crate::features::pipeline::job::TaskOutcome;
use crate::features::pipeline::jobs::lookbook::LookbookHost;
use crate::features::pipeline::jobs::lookbook::VARIANT_SEPARATOR;
use crate::features::pipeline::jobs::lookbook::batch::REF_PREFIX;
use crate::features::pipeline::jobs::lookbook::rewrite::RewriteAgent;
use crate::features::pipeline::jobs::lookbook::rewrite::RewriteSource;
use crate::features::pipeline::jobs::lookbook::rewrite::rewritten_prompt;
use crate::features::pipeline::jobs::lookbook::variant_target;
use crate::features::pipeline::jobs::lookbook::vision::Drawn;
use crate::features::pipeline::jobs::lookbook::vision::VisionTarget;
use crate::features::pipeline::jobs::lookbook::vision::inspect;
use crate::features::pipeline::jobs::review::Revision;
use crate::features::pipeline::jobs::review::SAVE_PROGRESS;
use crate::features::pipeline::jobs::review::check_cancel;
use crate::features::pipeline::jobs::review::code_check;
use crate::features::pipeline::jobs::review::failed;
use crate::features::pipeline::jobs::review::failed_issues;
use crate::features::pipeline::jobs::review::log_checks;
use crate::features::pipeline::jobs::review::merged_checks;
use crate::features::pipeline::jobs::review::passed;
use crate::features::pipeline::jobs::review::revisions_of;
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
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookGenerateRequest;
use crate::features::preproduction::lookbook::models::LookbookImage;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use crate::features::preproduction::lookbook::models::LookbookVersion;
use crate::features::preproduction::lookbook::prompt::variant_prompt;
use crate::features::preproduction::lookbook::rules::BASE_VARIANT;
use crate::features::preproduction::lookbook::rules::blank_base;
use crate::features::preproduction::lookbook::service::LookbookWorkspace;
use crate::features::settings::prompts::service::PromptWorkspace;
use crate::features::settings::prompts::styles::ResolvedStyle;
use crate::features::settings::prompts::styles::project_art_style;
use crate::features::workspace::session::WorkspaceSession;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use serde::Deserialize;
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::Ordering;

pub const KIND_LOOKBOOK_VISUAL: &str = "lookbookVisual";
const SCOPE: &str = "lookbook";
const WRITER_FEATURE: &str = "assistant";
const WRITER_LABEL: &str = "pipeline";
const VERIFIER_FEATURE: &str = "verifier";
const MAX_ATTEMPTS: u32 = 5;
const MISSING_ENTRY: &str = "the lookbook entry no longer exists";
const MISSING_VARIANT: &str = "the lookbook variant no longer exists";
const NO_BASE_IMAGE: &str = "the entry has no base image to use as the variant reference";
const START_PROGRESS: u8 = 10;

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct VisualSettings {
    pub max_attempts: u32,
}

pub struct VisualJob {
    host: Arc<dyn LookbookHost>,
    dir: PathBuf,
    project_id: i64,
    settings: VisualSettings,
    writer: AgentClient,
    verifier: AgentClient,
    revisions: HashMap<String, Revision>,
}

struct Drawing<'a> {
    workspace: &'a LookbookWorkspace,
    style: &'a ResolvedStyle,
    entry_id: &'a str,
    log: &'a TaskLog,
    cancel: &'a AtomicBool,
    subtasks: &'a Subtasks<'a>,
}

struct Assignment {
    variant_id: String,
    name: String,
    feedback: Vec<PipelineIssue>,
}

impl VisualJob {
    fn workspace(&self) -> Result<LookbookWorkspace, TaskOutcome> {
        Ok(LookbookWorkspace::new(
            self.host.projects().map_err(failed)?,
        ))
    }

    fn style(&self) -> Result<ResolvedStyle, TaskOutcome> {
        let projects = self.host.projects().map_err(failed)?;
        project_art_style(projects, self.project_id).map_err(failed)
    }

    fn book(&self, workspace: &LookbookWorkspace) -> Result<LookbookBook, TaskOutcome> {
        Ok(workspace
            .get(self.project_id)
            .map_err(failed)?
            .unwrap_or_default())
    }

    fn feedback_of(&self, task: &PipelineTask) -> Vec<PipelineIssue> {
        self.revisions
            .get(&task.chapter_id)
            .map(|revision| revision.feedback.clone())
            .unwrap_or_default()
    }

    fn template_of(
        &self,
        drawing: &Drawing,
        book: &LookbookBook,
        entry: &LookbookEntry,
        variant: &LookbookVariant,
    ) -> Result<String, TaskOutcome> {
        let prompts = PromptWorkspace::new(self.host.projects().map_err(failed)?);
        variant_prompt(&prompts, drawing.style, book, entry, variant).map_err(failed)
    }

    fn prompt_of(&self, drawing: &Drawing, source: &RewriteSource) -> Result<String, TaskOutcome> {
        if source.issues.is_empty() {
            return Ok(source.template.to_string());
        }
        let agent = RewriteAgent {
            client: &self.writer,
            log: drawing.log,
            cancel: drawing.cancel,
        };
        rewritten_prompt(&agent, source)
    }

    fn draw(
        &self,
        drawing: &Drawing,
        variant_id: &str,
        feedback: &[PipelineIssue],
    ) -> Result<(), TaskOutcome> {
        let book = self.book(drawing.workspace)?;
        let entry = entry_in(&book, drawing.entry_id)?;
        let variant = variant_in(entry, variant_id)?;
        let reference = reference_of(entry, &variant)?;
        let template = self.template_of(drawing, &book, entry, &variant)?;
        let issues = prompt_issues(feedback);
        let source = RewriteSource {
            entry,
            variant: &variant,
            template: &template,
            issues: &issues,
        };
        let prompt = self.prompt_of(drawing, &source)?;
        check_cancel(drawing.cancel)?;
        let image = self
            .host
            .render_lookbook(LookbookGenerateRequest {
                project_id: self.project_id,
                entry_id: entry.id.clone(),
                variant_id: variant.id.clone(),
                engine: book.engine,
                prompt: prompt.clone(),
                reference_path: reference,
            })
            .map_err(|error| TaskOutcome::Failed(error.detail))?;
        check_cancel(drawing.cancel)?;
        let version = drawing
            .workspace
            .update(self.project_id, |book| {
                attach_version(book, drawing.entry_id, variant_id, &prompt, image)
            })
            .map_err(failed)?;
        self.host.lookbook_changed(self.project_id);
        drawing
            .log
            .line(&format!("drew {} (version {version})", variant.name));
        Ok(())
    }

    fn verify_unless_stopped(
        &self,
        drawing: &Drawing,
        assignment: &Assignment,
        stopped: &AtomicBool,
    ) -> Result<u32, TaskOutcome> {
        if stopped.load(Ordering::SeqCst) {
            return Err(TaskOutcome::Cancelled);
        }
        let result = self.verify_variant(drawing, assignment);
        if result.is_err() {
            stopped.store(true, Ordering::SeqCst);
        }
        result
    }

    fn verify_variant(
        &self,
        drawing: &Drawing,
        assignment: &Assignment,
    ) -> Result<u32, TaskOutcome> {
        let variant_id = assignment.variant_id.as_str();
        let target = variant_target(drawing.entry_id, variant_id);
        let mut feedback = assignment.feedback.clone();
        let mut attempt = 1;
        loop {
            drawing.subtasks.attempt(variant_id, attempt);
            drawing.subtasks.phase(variant_id, RunPhase::Generating);
            self.draw(drawing, variant_id, &feedback)?;
            drawing.subtasks.phase(variant_id, RunPhase::Verifying);
            let checks = self.checks_of(drawing, variant_id)?;
            log_checks(drawing.log, &checks);
            check_cancel(drawing.cancel)?;
            if passed(&checks) || attempt > self.settings.max_attempts {
                drawing.subtasks.verified(variant_id, checks, attempt);
                return Ok(attempt);
            }
            feedback = own_issues(&target, failed_issues(&checks));
            attempt += 1;
            drawing.log.level(
                LogLevel::Warn,
                &format!(
                    "vision check of {} did not pass, redrawing (attempt {attempt})",
                    assignment.name
                ),
            );
        }
    }

    fn checks_of(
        &self,
        drawing: &Drawing,
        variant_id: &str,
    ) -> Result<Vec<PipelineCheck>, TaskOutcome> {
        let book = self.book(drawing.workspace)?;
        let entry = entry_in(&book, drawing.entry_id)?;
        let mut checks = vec![code_check(
            image_issue(entry, variant_id).into_iter().collect(),
        )];
        if let Some(drawn) = drawn_image(entry, variant_id).filter(|_| checks[0].pass) {
            let target = VisionTarget {
                entry,
                drawn: &drawn,
            };
            let looker = Looker {
                client: vision_client([&self.verifier, &self.writer]),
                log: drawing.log,
                cancel: drawing.cancel,
            };
            checks.push(inspect(&target, &looker));
        }
        label_issues(entry, &mut checks);
        Ok(checks)
    }

    fn draw_verified(
        &self,
        drawing: &Drawing,
        items: &[(String, Assignment)],
        progress: &dyn Fn(u8),
    ) -> Result<(), TaskOutcome> {
        let stopped = AtomicBool::new(false);
        let outcomes = drawing.subtasks.run(
            items,
            |assignment| self.verify_unless_stopped(drawing, assignment, &stopped),
            &|done, total| progress(done_progress(done, total)),
        );
        if let Some((_, error)) = failures(&outcomes).first() {
            return Err(TaskOutcome::Failed(error.to_string()));
        }
        if any_cancelled(&outcomes) {
            return Err(TaskOutcome::Cancelled);
        }
        let attempts = outcomes
            .iter()
            .filter_map(|outcome| outcome.result.as_ref().ok())
            .copied()
            .max()
            .unwrap_or(1);
        let checks = merged_checks(&drawing.subtasks.checks());
        progress(SAVE_PROGRESS);
        report(drawing.log, items.len(), checks, attempts);
        Ok(())
    }
}

impl PipelineJob for VisualJob {
    fn kind(&self) -> &'static str {
        KIND_LOOKBOOK_VISUAL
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
        let projects = self
            .host
            .projects()
            .map_err(|error| PipelineError::invalid(error.detail))?;
        let book = LookbookWorkspace::new(projects)
            .get(self.project_id)
            .map_err(|error| PipelineError::invalid(error.detail))?
            .unwrap_or_default();
        for task in tasks {
            let Some(entry) = book
                .entries
                .iter()
                .find(|entry| entry.id == task.chapter_id)
            else {
                return Err(PipelineError::not_found(format!(
                    "lookbook entry {} does not exist in project {}",
                    task.chapter_id, self.project_id
                )));
            };
            validate_variants(entry, task)?;
        }
        Ok(())
    }

    fn schedule(&self) -> PipelineSchedule {
        PipelineSchedule::CONCURRENT_STEPS_SEQUENTIAL_SUBTASKS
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
        let workspace = self.workspace()?;
        let style = self.style()?;
        let book = self.book(&workspace)?;
        let entry = entry_in(&book, &task.chapter_id)?;
        let feedback = self.feedback_of(task);
        let wanted = match task.subtask_ids() {
            requested if requested.is_empty() => first_ids(entry, &feedback),
            requested => requested_ids(entry, &requested),
        };
        let items = assignments(entry, &wanted, &feedback);
        subtasks.plan(&subtask_requests(&items));
        log.line(&format!("drawing {}: {} images", entry.name, wanted.len()));
        if !feedback.is_empty() {
            log.line(&format!(
                "rerun with {} comments from the previous run",
                feedback.len()
            ));
        }
        let drawing = Drawing {
            workspace: &workspace,
            style: &style,
            entry_id: &task.chapter_id,
            log,
            cancel,
            subtasks,
        };
        progress(START_PROGRESS);
        self.draw_verified(&drawing, &items, progress)
    }
}

pub struct VisualJobFactory {
    open_host: HostOpener<dyn LookbookHost>,
}

impl VisualJobFactory {
    pub fn new(open_host: HostOpener<dyn LookbookHost>) -> Self {
        Self { open_host }
    }
}

impl JobFactory for VisualJobFactory {
    fn kind(&self) -> &'static str {
        KIND_LOOKBOOK_VISUAL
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
        let mut settings: VisualSettings = serde_json::from_value(params.clone())
            .map_err(|error| PipelineError::invalid(format!("params are malformed: {error}")))?;
        settings.max_attempts = settings.max_attempts.min(MAX_ATTEMPTS);
        Ok(Box::new(VisualJob {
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

fn entry_in<'a>(book: &'a LookbookBook, entry_id: &str) -> Result<&'a LookbookEntry, TaskOutcome> {
    book.entries
        .iter()
        .find(|entry| entry.id == entry_id)
        .ok_or_else(|| TaskOutcome::Failed(MISSING_ENTRY.to_string()))
}

fn variant_in(entry: &LookbookEntry, variant_id: &str) -> Result<LookbookVariant, TaskOutcome> {
    if let Some(variant) = variant_of(entry, variant_id) {
        return Ok(variant.clone());
    }
    if variant_id == BASE_VARIANT {
        return Ok(blank_base());
    }
    Err(TaskOutcome::Failed(MISSING_VARIANT.to_string()))
}

fn variant_of<'a>(entry: &'a LookbookEntry, variant_id: &str) -> Option<&'a LookbookVariant> {
    entry
        .variants
        .iter()
        .find(|variant| variant.id == variant_id)
}

fn base_variant(entry: &LookbookEntry) -> Option<&LookbookVariant> {
    entry.variants.iter().find(|variant| variant.base)
}

fn base_id(entry: &LookbookEntry) -> String {
    base_variant(entry).map_or_else(|| BASE_VARIANT.to_string(), |variant| variant.id.clone())
}

fn ordered_ids(entry: &LookbookEntry) -> Vec<String> {
    let mut ids = vec![base_id(entry)];
    ids.extend(
        entry
            .variants
            .iter()
            .filter(|variant| !variant.base)
            .map(|variant| variant.id.clone()),
    );
    ids
}

fn first_ids(entry: &LookbookEntry, feedback: &[PipelineIssue]) -> Vec<String> {
    let targets = variant_targets(entry, feedback);
    if targets.is_empty() {
        return ordered_ids(entry);
    }
    picked_ids(entry, &targets)
}

fn requested_ids(entry: &LookbookEntry, requested: &[String]) -> Vec<String> {
    let base = base_id(entry);
    let rebase = !has_base_image(entry);
    ordered_ids(entry)
        .into_iter()
        .filter(|id| requested.contains(id) || (rebase && *id == base))
        .collect()
}

fn assignments(
    entry: &LookbookEntry,
    wanted: &[String],
    feedback: &[PipelineIssue],
) -> Vec<(String, Assignment)> {
    wanted
        .iter()
        .map(|id| {
            let assignment = Assignment {
                variant_id: id.clone(),
                name: variant_name(entry, id),
                feedback: aimed_issues(&variant_target(&entry.id, id), feedback),
            };
            (id.clone(), assignment)
        })
        .collect()
}

fn subtask_requests(items: &[(String, Assignment)]) -> Vec<SubtaskRequest> {
    items
        .iter()
        .map(|(id, assignment)| SubtaskRequest {
            id: id.clone(),
            label: assignment.name.clone(),
        })
        .collect()
}

fn variant_name(entry: &LookbookEntry, variant_id: &str) -> String {
    variant_in(entry, variant_id).map_or_else(|_| variant_id.to_string(), |variant| variant.name)
}

fn validate_variants(entry: &LookbookEntry, task: &TaskRequest) -> PipelineResult<()> {
    let known = ordered_ids(entry);
    match task
        .subtasks
        .iter()
        .find(|subtask| !known.contains(&subtask.id))
    {
        Some(subtask) => Err(PipelineError::not_found(format!(
            "variant {} does not exist in lookbook entry {}",
            subtask.id, entry.name
        ))),
        None => Ok(()),
    }
}

fn picked_ids(entry: &LookbookEntry, targets: &[String]) -> Vec<String> {
    let base = base_id(entry);
    let rebase = targets.contains(&base) || !has_base_image(entry);
    ordered_ids(entry)
        .into_iter()
        .filter(|id| rebase || targets.contains(id))
        .collect()
}

fn variant_targets(entry: &LookbookEntry, feedback: &[PipelineIssue]) -> Vec<String> {
    let prefix = format!("{REF_PREFIX}{}{VARIANT_SEPARATOR}", entry.id);
    let mut targets: Vec<String> = Vec::new();
    for id in feedback
        .iter()
        .filter_map(|issue| issue.target.as_deref())
        .filter_map(|target| target.strip_prefix(&prefix))
    {
        if !targets.iter().any(|known| known == id) {
            targets.push(id.to_string());
        }
    }
    targets
}

fn aimed_issues(target: &str, feedback: &[PipelineIssue]) -> Vec<PipelineIssue> {
    feedback
        .iter()
        .filter(|issue| issue.target.as_deref() == Some(target))
        .cloned()
        .collect()
}

fn own_issues(target: &str, issues: Vec<PipelineIssue>) -> Vec<PipelineIssue> {
    issues
        .into_iter()
        .filter(|issue| issue.target.as_deref().is_none_or(|aim| aim == target))
        .collect()
}

fn prompt_issues(feedback: &[PipelineIssue]) -> Vec<String> {
    feedback
        .iter()
        .filter(|issue| issue.code != SCORE_ISSUE)
        .map(|issue| format!("- {}", issue.message))
        .collect()
}

fn has_base_image(entry: &LookbookEntry) -> bool {
    base_variant(entry).is_some_and(LookbookVariant::has_version)
}

fn active_image(variant: &LookbookVariant) -> Option<PathBuf> {
    let active = variant.active?;
    variant
        .versions
        .iter()
        .find(|version| version.no == active)
        .map(|version| PathBuf::from(&version.path))
}

fn reference_of(
    entry: &LookbookEntry,
    variant: &LookbookVariant,
) -> Result<Option<String>, TaskOutcome> {
    if variant.base {
        return Ok(None);
    }
    base_variant(entry)
        .and_then(active_image)
        .filter(|path| path.is_file())
        .map(|path| Some(path.to_string_lossy().into_owned()))
        .ok_or_else(|| TaskOutcome::Failed(NO_BASE_IMAGE.to_string()))
}

fn attach_version(
    book: &mut LookbookBook,
    entry_id: &str,
    variant_id: &str,
    prompt: &str,
    image: LookbookImage,
) -> AppResult<i64> {
    let entry = book
        .entries
        .iter_mut()
        .find(|entry| entry.id == entry_id)
        .ok_or_else(|| AppError::not_found(MISSING_ENTRY))?;
    let position = variant_position(entry, variant_id)?;
    let variant = &mut entry.variants[position];
    variant.prompt = prompt.to_string();
    Ok(attach_image(variant, image))
}

fn variant_position(entry: &mut LookbookEntry, variant_id: &str) -> AppResult<usize> {
    if let Some(position) = entry
        .variants
        .iter()
        .position(|variant| variant.id == variant_id)
    {
        return Ok(position);
    }
    if variant_id != BASE_VARIANT {
        return Err(AppError::not_found(MISSING_VARIANT));
    }
    if let Some(position) = entry.variants.iter().position(|variant| variant.base) {
        return Ok(position);
    }
    entry.variants.insert(0, blank_base());
    Ok(0)
}

fn attach_image(variant: &mut LookbookVariant, image: LookbookImage) -> i64 {
    let no = variant
        .versions
        .iter()
        .map(|version| version.no)
        .max()
        .unwrap_or(0)
        + 1;
    variant.versions.push(LookbookVersion {
        no,
        path: image.path,
        at: image.at,
        source: image.source,
    });
    variant.active = Some(no);
    no
}

fn image_issue(entry: &LookbookEntry, variant_id: &str) -> Option<PipelineIssue> {
    let target = Some(variant_target(&entry.id, variant_id));
    let Some(variant) = subject_of(entry, variant_id) else {
        return Some(PipelineIssue::new(
            "missing_variant",
            format!("biến thể {variant_id} của mục {} không còn", entry.name),
            target,
        ));
    };
    match active_image(variant) {
        None => Some(PipelineIssue::new(
            "no_active_version",
            format!("biến thể {} chưa có ảnh đang dùng", variant.name),
            target,
        )),
        Some(path) if !path.is_file() => Some(PipelineIssue::new(
            "missing_image",
            format!("file ảnh biến thể {} không tồn tại", variant.name),
            target,
        )),
        Some(_) => None,
    }
}

fn subject_of<'a>(entry: &'a LookbookEntry, variant_id: &str) -> Option<&'a LookbookVariant> {
    if variant_id == BASE_VARIANT {
        base_variant(entry)
    } else {
        variant_of(entry, variant_id)
    }
}

fn drawn_image(entry: &LookbookEntry, variant_id: &str) -> Option<Drawn> {
    subject_of(entry, variant_id).and_then(drawn_of)
}

fn drawn_of(variant: &LookbookVariant) -> Option<Drawn> {
    let path = active_image(variant).filter(|path| path.is_file())?;
    Some(Drawn {
        variant: variant.clone(),
        path,
    })
}

fn label_issues(entry: &LookbookEntry, checks: &mut [PipelineCheck]) {
    checks
        .iter_mut()
        .flat_map(|check| check.issues.iter_mut())
        .for_each(|issue| issue.label = variant_label(entry, issue));
}

fn variant_label(entry: &LookbookEntry, issue: &PipelineIssue) -> Option<String> {
    let prefix = format!("{REF_PREFIX}{}{VARIANT_SEPARATOR}", entry.id);
    let id = issue.target.as_deref()?.strip_prefix(&prefix)?;
    variant_of(entry, id).map(|variant| variant.name.clone())
}

fn report(log: &TaskLog, images: usize, checks: Vec<PipelineCheck>, attempts: u32) {
    let summary = format!("{images} images");
    if passed(&checks) {
        log.level(
            LogLevel::Ok,
            &format!("vision check passed after {attempts} attempts: {summary}"),
        );
        log.set_result(&summary);
    } else {
        let note = format!("vision check did not pass after {attempts} attempts");
        log.level(
            LogLevel::Warn,
            &format!("{note}, kept for review: {summary}"),
        );
        log.set_result(&format!("{summary} · {note}"));
    }
    log.set_checks(checks, attempts);
}

fn done_progress(done: usize, total: usize) -> u8 {
    let span = usize::from(SAVE_PROGRESS - START_PROGRESS);
    let step = span * done / total.max(1);
    START_PROGRESS + u8::try_from(step).unwrap_or(0)
}
