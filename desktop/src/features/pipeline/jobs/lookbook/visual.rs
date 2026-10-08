use crate::features::pipeline::agent::AgentClient;
use crate::features::pipeline::job::JobFactory;
use crate::features::pipeline::job::PipelineJob;
use crate::features::pipeline::job::TaskOutcome;
use crate::features::pipeline::jobs::lookbook::LookbookHost;
use crate::features::pipeline::jobs::lookbook::VARIANT_SEPARATOR;
use crate::features::pipeline::jobs::lookbook::apply::BASE_VARIANT;
use crate::features::pipeline::jobs::lookbook::apply::blank_base;
use crate::features::pipeline::jobs::lookbook::batch::REF_PREFIX;
use crate::features::pipeline::jobs::lookbook::rewrite::RewriteAgent;
use crate::features::pipeline::jobs::lookbook::rewrite::RewriteSource;
use crate::features::pipeline::jobs::lookbook::rewrite::rewritten_prompt;
use crate::features::pipeline::jobs::lookbook::variant_target;
use crate::features::pipeline::jobs::lookbook::vision::Drawn;
use crate::features::pipeline::jobs::lookbook::vision::Looker;
use crate::features::pipeline::jobs::lookbook::vision::SCORE_ISSUE;
use crate::features::pipeline::jobs::lookbook::vision::VisionTarget;
use crate::features::pipeline::jobs::lookbook::vision::inspect;
use crate::features::pipeline::jobs::review::Revision;
use crate::features::pipeline::jobs::review::SAVE_PROGRESS;
use crate::features::pipeline::jobs::review::attempt_progress;
use crate::features::pipeline::jobs::review::check_cancel;
use crate::features::pipeline::jobs::review::code_check;
use crate::features::pipeline::jobs::review::failed;
use crate::features::pipeline::jobs::review::failed_issues;
use crate::features::pipeline::jobs::review::log_checks;
use crate::features::pipeline::jobs::review::passed;
use crate::features::pipeline::jobs::review::revisions_of;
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
use crate::features::preproduction::lookbook::models::LookbookGenerateRequest;
use crate::features::preproduction::lookbook::models::LookbookImage;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use crate::features::preproduction::lookbook::models::LookbookVersion;
use crate::features::preproduction::lookbook::prompt::variant_prompt;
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

pub const KIND_LOOKBOOK_VISUAL: &str = "lookbookVisual";
const SCOPE: &str = "lookbook";
const WRITER_FEATURE: &str = "workflow";
const VERIFIER_FEATURE: &str = "verifier";
const VISION_CLIS: [&str; 2] = ["claude", "codex"];
const MAX_ATTEMPTS: u32 = 5;
const MISSING_ENTRY: &str = "the lookbook entry no longer exists";
const MISSING_VARIANT: &str = "the lookbook variant no longer exists";
const NO_BASE_IMAGE: &str = "the entry has no base image to use as the variant reference";
const START_PROGRESS: u8 = 10;
const DRAW_PROGRESS: u8 = 55;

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
}

struct Round<'a> {
    wanted: &'a [String],
    feedback: &'a [PipelineIssue],
    attempt: u32,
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

    fn vision_client(&self) -> Option<&AgentClient> {
        [&self.verifier, &self.writer].into_iter().find(|client| {
            client
                .provider()
                .is_ok_and(|id| VISION_CLIS.contains(&id.as_str()))
        })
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
        let issues = issues_of(entry, &variant, feedback);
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

    fn draw_round(
        &self,
        drawing: &Drawing,
        round: &Round,
        progress: &dyn Fn(u8),
    ) -> Result<(), TaskOutcome> {
        for (index, variant_id) in round.wanted.iter().enumerate() {
            check_cancel(drawing.cancel)?;
            progress(round_progress(round, index));
            self.draw(drawing, variant_id, round.feedback)?;
        }
        Ok(())
    }

    fn checks_of(
        &self,
        drawing: &Drawing,
        drawn_ids: &[String],
    ) -> Result<Vec<PipelineCheck>, TaskOutcome> {
        let book = self.book(drawing.workspace)?;
        let entry = entry_in(&book, drawing.entry_id)?;
        let mut checks = vec![code_check(image_issues(entry, drawn_ids))];
        let drawn = drawn_images(entry, drawn_ids);
        if checks[0].pass && !drawn.is_empty() {
            let target = VisionTarget {
                entry,
                drawn: &drawn,
                style: &drawing.style.text,
            };
            let looker = Looker {
                client: self.vision_client(),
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
        first: Vec<String>,
        feedback: Vec<PipelineIssue>,
        progress: &dyn Fn(u8),
    ) -> Result<(), TaskOutcome> {
        let mut wanted = first;
        let mut feedback = feedback;
        let mut drawn_ids: Vec<String> = Vec::new();
        let mut attempt = 1;
        loop {
            let round = Round {
                wanted: &wanted,
                feedback: &feedback,
                attempt,
            };
            self.draw_round(drawing, &round, progress)?;
            remember(&mut drawn_ids, &wanted);
            progress(attempt_progress(attempt));
            let checks = self.checks_of(drawing, &drawn_ids)?;
            log_checks(drawing.log, &checks);
            check_cancel(drawing.cancel)?;
            if passed(&checks) || attempt > self.settings.max_attempts {
                progress(SAVE_PROGRESS);
                report(drawing.log, drawn_ids.len(), checks, attempt);
                return Ok(());
            }
            feedback = failed_issues(&checks);
            let book = self.book(drawing.workspace)?;
            wanted = redraw_ids(entry_in(&book, drawing.entry_id)?, &feedback, &drawn_ids);
            drawing.log.level(
                LogLevel::Warn,
                &format!(
                    "vision check did not pass, redrawing {} images (attempt {})",
                    wanted.len(),
                    attempt + 1
                ),
            );
            attempt += 1;
        }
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
            if !book.entries.iter().any(|entry| entry.id == task.chapter_id) {
                return Err(PipelineError::not_found(format!(
                    "lookbook entry {} does not exist in project {}",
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
        let workspace = self.workspace()?;
        let style = self.style()?;
        let book = self.book(&workspace)?;
        let entry = entry_in(&book, &task.chapter_id)?;
        let feedback = self.feedback_of(task);
        let wanted = first_ids(entry, &feedback);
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
        };
        progress(START_PROGRESS);
        self.draw_verified(&drawing, wanted, feedback, progress)
    }
}

pub struct VisualJobFactory {
    host: Arc<dyn LookbookHost>,
}

impl VisualJobFactory {
    pub fn new(host: Arc<dyn LookbookHost>) -> Self {
        Self { host }
    }
}

impl JobFactory for VisualJobFactory {
    fn kind(&self) -> &'static str {
        KIND_LOOKBOOK_VISUAL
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
        let mut settings: VisualSettings = serde_json::from_value(params.clone())
            .map_err(|error| PipelineError::invalid(format!("params are malformed: {error}")))?;
        settings.max_attempts = settings.max_attempts.min(MAX_ATTEMPTS);
        Ok(Box::new(VisualJob {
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

fn redraw_ids(
    entry: &LookbookEntry,
    feedback: &[PipelineIssue],
    drawn_ids: &[String],
) -> Vec<String> {
    let targets = variant_targets(entry, feedback);
    if targets.is_empty() {
        return ordered_ids(entry)
            .into_iter()
            .filter(|id| drawn_ids.contains(id))
            .collect();
    }
    picked_ids(entry, &targets)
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

fn issues_of(
    entry: &LookbookEntry,
    variant: &LookbookVariant,
    feedback: &[PipelineIssue],
) -> Vec<String> {
    let target = variant_target(&entry.id, &variant.id);
    feedback
        .iter()
        .filter(|issue| issue.code != SCORE_ISSUE && issue.target.as_deref() == Some(&target))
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

fn remember(drawn_ids: &mut Vec<String>, wanted: &[String]) {
    for id in wanted {
        if !drawn_ids.contains(id) {
            drawn_ids.push(id.clone());
        }
    }
}

fn image_issues(entry: &LookbookEntry, drawn_ids: &[String]) -> Vec<PipelineIssue> {
    drawn_ids
        .iter()
        .filter_map(|id| image_issue(entry, id))
        .collect()
}

fn image_issue(entry: &LookbookEntry, variant_id: &str) -> Option<PipelineIssue> {
    let target = Some(variant_target(&entry.id, variant_id));
    let variant = if variant_id == BASE_VARIANT {
        base_variant(entry)
    } else {
        variant_of(entry, variant_id)
    };
    let Some(variant) = variant else {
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

fn drawn_images(entry: &LookbookEntry, drawn_ids: &[String]) -> Vec<Drawn> {
    let base = base_id(entry);
    ordered_ids(entry)
        .iter()
        .filter(|id| **id == base || drawn_ids.contains(id))
        .filter_map(|id| variant_of(entry, id))
        .filter_map(drawn_of)
        .collect()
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

fn round_progress(round: &Round, index: usize) -> u8 {
    if round.attempt > 1 {
        return attempt_progress(round.attempt);
    }
    let span = usize::from(DRAW_PROGRESS - START_PROGRESS);
    let step = span * index / round.wanted.len().max(1);
    START_PROGRESS + u8::try_from(step).unwrap_or(0)
}
