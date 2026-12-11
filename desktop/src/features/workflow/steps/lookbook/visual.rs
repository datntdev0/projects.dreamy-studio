use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookGenerateRequest;
use crate::features::preproduction::lookbook::models::LookbookImage;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use crate::features::preproduction::lookbook::models::LookbookVersion;
use crate::features::preproduction::lookbook::prompt::variant_prompt;
use crate::features::settings::prompts::service::PromptWorkspace;
use crate::features::workflow::models::TaskPlan;
use crate::features::workflow::models::TaskScope;
use crate::features::workflow::models::WorkflowChapter;
use crate::features::workflow::scheduler::PlanContext;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepFailure;
use crate::features::workflow::scheduler::StepOutput;
use crate::features::workflow::scheduler::StepRunner;
use crate::features::workflow::steps::failure;
use crate::features::workflow::steps::lookbook::base_position;
use crate::features::workflow::steps::lookbook::base_variant;
use crate::features::workflow::steps::lookbook::blank_base;
use crate::features::workflow::steps::lookbook::read_book;
use crate::features::workflow::steps::lookbook::resolved_style_of;
use crate::features::workflow::steps::lookbook::workspace_of;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use serde::Deserialize;
use serde::Serialize;

const NO_ENTRY: &str = "task chưa gắn với mục lookbook nào";
const MISSING_ENTRY: &str = "mục lookbook không còn tồn tại";

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct VisualReference {
    pub entry_id: String,
    pub variant_id: String,
    pub version: i64,
    pub path: String,
}

pub struct VisualStep;

impl StepRunner for VisualStep {
    fn plan(&self, ctx: &PlanContext) -> Result<Vec<TaskPlan>, StepFailure> {
        let book = read_book(ctx.host, ctx.project_id).map_err(failure)?;
        Ok(book
            .entries
            .iter()
            .filter_map(|entry| entry_plan(entry, ctx))
            .collect())
    }

    fn run(&self, ctx: &StepContext) -> Result<StepOutput, StepFailure> {
        let entry_id = ctx
            .job
            .task
            .scope
            .entry_id
            .clone()
            .ok_or_else(|| StepFailure::failed(NO_ENTRY))?;
        let project_id = ctx.job.project_id;
        let workspace = workspace_of(ctx.host).map_err(failure)?;
        let book = workspace
            .get(project_id)
            .map_err(failure)?
            .unwrap_or_default();
        let entry = book
            .entries
            .iter()
            .find(|entry| entry.id == entry_id)
            .ok_or_else(|| StepFailure::skipped(MISSING_ENTRY))?;
        let variant = base_variant(entry).cloned().unwrap_or_else(blank_base);
        ctx.reporter.progress(10, "Dựng prompt");
        let prompt = prompt_of(ctx, &book, entry, &variant)?;
        ctx.check_cancel()?;
        ctx.reporter.progress(30, "Vẽ ảnh lookbook");
        let image = render(ctx, &book, &variant, &entry_id, &prompt)?;
        ctx.check_cancel()?;
        let path = image.path.clone();
        let version = workspace
            .update(project_id, |book| {
                attach_version(book, &entry_id, &prompt, image)
            })
            .map_err(failure)?;
        ctx.host.lookbook_changed(project_id);
        Ok(StepOutput {
            summary: format!("Vẽ {} (v{version})", entry.name),
            reference: serde_json::to_value(VisualReference {
                entry_id,
                variant_id: variant.id,
                version,
                path,
            })
            .map_err(failure)?,
        })
    }
}

fn entry_plan(entry: &LookbookEntry, ctx: &PlanContext) -> Option<TaskPlan> {
    let chapter_ids = covered_chapters(entry, ctx.chapters);
    let wanted = ctx.overwrite || !has_base_image(entry);
    (wanted && !chapter_ids.is_empty()).then(|| TaskPlan {
        id: entry.id.clone(),
        label: entry.name.clone(),
        scope: TaskScope {
            chapter_ids,
            entry_id: Some(entry.id.clone()),
        },
    })
}

fn covered_chapters(entry: &LookbookEntry, chapters: &[WorkflowChapter]) -> Vec<String> {
    chapters
        .iter()
        .filter(|chapter| entry.chapters.contains(&chapter.id))
        .map(|chapter| chapter.id.clone())
        .collect()
}

fn has_base_image(entry: &LookbookEntry) -> bool {
    base_variant(entry).is_some_and(LookbookVariant::has_version)
}

fn prompt_of(
    ctx: &StepContext,
    book: &LookbookBook,
    entry: &LookbookEntry,
    variant: &LookbookVariant,
) -> Result<String, StepFailure> {
    let prompts = PromptWorkspace::new(ctx.host.projects().map_err(failure)?);
    let style = resolved_style_of(ctx)?;
    variant_prompt(&prompts, &style, book, entry, variant).map_err(failure)
}

fn render(
    ctx: &StepContext,
    book: &LookbookBook,
    variant: &LookbookVariant,
    entry_id: &str,
    prompt: &str,
) -> Result<LookbookImage, StepFailure> {
    ctx.host
        .render_lookbook(LookbookGenerateRequest {
            project_id: ctx.job.project_id,
            entry_id: entry_id.to_string(),
            variant_id: variant.id.clone(),
            engine: book.engine,
            prompt: prompt.to_string(),
            reference_path: None,
        })
        .map_err(|error| StepFailure::failed(error.detail))
}

fn attach_version(
    book: &mut LookbookBook,
    entry_id: &str,
    prompt: &str,
    image: LookbookImage,
) -> AppResult<i64> {
    let entry = book
        .entries
        .iter_mut()
        .find(|entry| entry.id == entry_id)
        .ok_or_else(|| AppError::not_found(MISSING_ENTRY))?;
    let position = base_position(entry);
    let variant = &mut entry.variants[position];
    variant.prompt = prompt.to_string();
    Ok(attach_image(variant, image))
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
