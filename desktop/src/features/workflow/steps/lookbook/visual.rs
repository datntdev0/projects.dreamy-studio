use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookGenerateRequest;
use crate::features::preproduction::lookbook::models::LookbookImage;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use crate::features::preproduction::lookbook::models::LookbookVersion;
use crate::features::preproduction::lookbook::prompt::variant_prompt;
use crate::features::preproduction::lookbook::service::LookbookWorkspace;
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
use crate::features::workflow::steps::feedback_targets;
use crate::features::workflow::steps::lookbook::BASE_VARIANT;
use crate::features::workflow::steps::lookbook::base_image;
use crate::features::workflow::steps::lookbook::base_position;
use crate::features::workflow::steps::lookbook::base_variant;
use crate::features::workflow::steps::lookbook::blank_base;
use crate::features::workflow::steps::lookbook::read_book;
use crate::features::workflow::steps::lookbook::resolved_style_of;
use crate::features::workflow::steps::lookbook::rewrite::RewriteSource;
use crate::features::workflow::steps::lookbook::rewrite::rewritten_prompt;
use crate::features::workflow::steps::lookbook::variant_of;
use crate::features::workflow::steps::lookbook::variant_targets_prefix;
use crate::features::workflow::steps::lookbook::workspace_of;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use serde::Deserialize;
use serde::Serialize;

const NO_ENTRY: &str = "task chưa gắn với mục lookbook nào";
const MISSING_ENTRY: &str = "mục lookbook không còn tồn tại";
const MISSING_VARIANT: &str = "biến thể lookbook không còn tồn tại";
const NO_BASE_IMAGE: &str = "chưa có ảnh base để làm tham chiếu cho biến thể";
const NOTHING_TO_DRAW: &str = "mục lookbook không còn ảnh nào cần vẽ";
const START_PROGRESS: u8 = 10;
const DRAW_PROGRESS: u8 = 85;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct VisualImage {
    pub variant_id: String,
    pub version: i64,
    pub path: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct VisualReference {
    pub entry_id: String,
    pub images: Vec<VisualImage>,
}

struct Drawing<'a> {
    workspace: &'a LookbookWorkspace,
    entry_id: &'a str,
    variant_id: &'a str,
}

pub struct VisualStep;

impl StepRunner for VisualStep {
    fn plan(&self, ctx: &PlanContext) -> Result<Vec<TaskPlan>, StepFailure> {
        let book = read_book(ctx.host, ctx.project_id).map_err(failure)?;
        Ok(book
            .entries
            .iter()
            .filter(|entry| ctx.lookbook_kinds.contains(&entry.kind))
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
        let workspace = workspace_of(ctx.host).map_err(failure)?;
        let book = current_book(ctx, &workspace)?;
        let entry = entry_in(&book, &entry_id)?;
        let wanted = redraw_ids(ctx, entry);
        if wanted.is_empty() {
            return Err(StepFailure::skipped(NOTHING_TO_DRAW));
        }
        let mut images = Vec::new();
        for (index, variant_id) in wanted.iter().enumerate() {
            ctx.check_cancel()?;
            ctx.reporter
                .progress(progress_at(index, wanted.len()), &draw_note(index, &wanted));
            let drawing = Drawing {
                workspace: &workspace,
                entry_id: &entry_id,
                variant_id,
            };
            images.push(draw(ctx, &drawing)?);
        }
        ctx.host.lookbook_changed(ctx.job.project_id);
        Ok(StepOutput {
            summary: format!("Vẽ {}: {} ảnh", entry.name, images.len()),
            reference: serde_json::to_value(VisualReference { entry_id, images })
                .map_err(failure)?,
        })
    }
}

fn entry_plan(entry: &LookbookEntry, ctx: &PlanContext) -> Option<TaskPlan> {
    let chapter_ids = covered_chapters(entry, ctx.chapters);
    let variant_ids = planned_variants(entry, ctx.overwrite);
    (!variant_ids.is_empty() && !chapter_ids.is_empty()).then(|| TaskPlan {
        id: entry.id.clone(),
        label: entry.name.clone(),
        scope: TaskScope {
            chapter_ids,
            entry_id: Some(entry.id.clone()),
            variant_ids,
        },
    })
}

fn planned_variants(entry: &LookbookEntry, overwrite: bool) -> Vec<String> {
    let redraw_all = overwrite || !has_base_image(entry);
    let mut ids: Vec<String> = ordered_variants(entry)
        .filter(|variant| redraw_all || !variant.has_version())
        .map(|variant| variant.id.clone())
        .collect();
    if base_variant(entry).is_none() {
        ids.insert(0, BASE_VARIANT.to_string());
    }
    ids
}

fn ordered_variants(entry: &LookbookEntry) -> impl Iterator<Item = &LookbookVariant> {
    let base = entry.variants.iter().filter(|variant| variant.base);
    base.chain(entry.variants.iter().filter(|variant| !variant.base))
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

fn base_id(entry: &LookbookEntry) -> String {
    base_variant(entry).map_or_else(|| BASE_VARIANT.to_string(), |variant| variant.id.clone())
}

fn scoped_ids(ctx: &StepContext, entry: &LookbookEntry) -> Vec<String> {
    let scoped = &ctx.job.task.scope.variant_ids;
    if scoped.is_empty() {
        vec![base_id(entry)]
    } else {
        scoped.clone()
    }
}

fn redraw_ids(ctx: &StepContext, entry: &LookbookEntry) -> Vec<String> {
    let base = base_id(entry);
    let scoped = scoped_ids(ctx, entry);
    let targets = feedback_targets(&ctx.job.feedback, &variant_targets_prefix(&entry.id));
    let rebase = targets.contains(&base);
    let mut ids: Vec<String> = ordered_variants(entry)
        .map(|variant| variant.id.clone())
        .filter(|id| {
            rebase || (scoped.contains(id) && (targets.is_empty() || targets.contains(id)))
        })
        .collect();
    let needs_base = scoped.contains(&base) && base_variant(entry).is_none();
    if (needs_base || !has_base_image(entry)) && !ids.contains(&base) {
        ids.insert(0, base);
    }
    ids
}

fn progress_at(index: usize, total: usize) -> u8 {
    let span = usize::from(DRAW_PROGRESS - START_PROGRESS);
    START_PROGRESS + u8::try_from(span * index / total.max(1)).unwrap_or(0)
}

fn draw_note(index: usize, wanted: &[String]) -> String {
    format!("Vẽ ảnh lookbook {}/{}", index + 1, wanted.len())
}

fn current_book(
    ctx: &StepContext,
    workspace: &LookbookWorkspace,
) -> Result<LookbookBook, StepFailure> {
    Ok(workspace
        .get(ctx.job.project_id)
        .map_err(failure)?
        .unwrap_or_default())
}

fn entry_in<'a>(book: &'a LookbookBook, entry_id: &str) -> Result<&'a LookbookEntry, StepFailure> {
    book.entries
        .iter()
        .find(|entry| entry.id == entry_id)
        .ok_or_else(|| StepFailure::skipped(MISSING_ENTRY))
}

fn variant_in(entry: &LookbookEntry, variant_id: &str) -> Result<LookbookVariant, StepFailure> {
    if let Some(variant) = variant_of(entry, variant_id) {
        return Ok(variant.clone());
    }
    if variant_id == BASE_VARIANT {
        return Ok(blank_base());
    }
    Err(StepFailure::skipped(MISSING_VARIANT))
}

fn reference_of(
    entry: &LookbookEntry,
    variant: &LookbookVariant,
) -> Result<Option<String>, StepFailure> {
    if variant.base {
        return Ok(None);
    }
    base_image(entry)
        .filter(|path| path.is_file())
        .map(|path| Some(path.to_string_lossy().into_owned()))
        .ok_or_else(|| StepFailure::failed(NO_BASE_IMAGE))
}

fn draw(ctx: &StepContext, drawing: &Drawing) -> Result<VisualImage, StepFailure> {
    let book = current_book(ctx, drawing.workspace)?;
    let entry = entry_in(&book, drawing.entry_id)?;
    let variant = variant_in(entry, drawing.variant_id)?;
    let reference = reference_of(entry, &variant)?;
    let template = prompt_of(ctx, &book, entry, &variant)?;
    let source = RewriteSource {
        entry,
        variant: &variant,
        template: &template,
    };
    let prompt = rewritten_prompt(ctx, &source);
    ctx.check_cancel()?;
    let image = render(ctx, &book, drawing.entry_id, &variant, &prompt, reference)?;
    ctx.check_cancel()?;
    let path = image.path.clone();
    let version = drawing
        .workspace
        .update(ctx.job.project_id, |book| {
            attach_version(book, drawing, &prompt, image)
        })
        .map_err(failure)?;
    Ok(VisualImage {
        variant_id: variant.id,
        version,
        path,
    })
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
    entry_id: &str,
    variant: &LookbookVariant,
    prompt: &str,
    reference_path: Option<String>,
) -> Result<LookbookImage, StepFailure> {
    ctx.host
        .render_lookbook(LookbookGenerateRequest {
            project_id: ctx.job.project_id,
            entry_id: entry_id.to_string(),
            variant_id: variant.id.clone(),
            engine: book.engine,
            prompt: prompt.to_string(),
            reference_path,
        })
        .map_err(|error| StepFailure::failed(error.detail))
}

fn attach_version(
    book: &mut LookbookBook,
    drawing: &Drawing,
    prompt: &str,
    image: LookbookImage,
) -> AppResult<i64> {
    let entry = book
        .entries
        .iter_mut()
        .find(|entry| entry.id == drawing.entry_id)
        .ok_or_else(|| AppError::not_found(MISSING_ENTRY))?;
    let position = variant_position(entry, drawing.variant_id)?;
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
    if variant_id == BASE_VARIANT {
        return Ok(base_position(entry));
    }
    Err(AppError::not_found(MISSING_VARIANT))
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
