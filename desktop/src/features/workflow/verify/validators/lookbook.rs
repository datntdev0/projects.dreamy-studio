use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::service::LookbookWorkspace;
use crate::features::workflow::models::WorkflowCheck;
use crate::features::workflow::models::WorkflowIssue;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepOutput;
use crate::features::workflow::steps::lookbook::LookbookReference;
use crate::features::workflow::steps::lookbook::describe;
use crate::features::workflow::steps::lookbook::entry_line;
use crate::features::workflow::steps::lookbook::knowledge_lines;
use crate::features::workflow::steps::lookbook::listing;
use crate::features::workflow::steps::lookbook::load_material;
use crate::features::workflow::steps::lookbook::name_key;
use crate::features::workflow::steps::lookbook::unrendered_entries;
use crate::features::workflow::steps::reference_of;
use crate::features::workflow::verify::plan::ReviewRequest;
use crate::features::workflow::verify::plan::StepChecks;
use crate::features::workflow::verify::plan::VisionBatch;
use crate::features::workflow::verify::plan::VisionRequest;
use crate::features::workflow::verify::score::code_check;
use std::collections::HashSet;
use std::path::PathBuf;

const REVIEW_PROMPT: &str = include_str!("../../prompts/review-lookbook.md");
const VISION_PROMPT: &str = include_str!("../../prompts/vision-lookbook.md");
const REVIEW_PURPOSE: &str = "workflow lookbook review";
const VISION_PURPOSE: &str = "workflow lookbook vision";
const VISION_BATCH: usize = 4;

type RenderedImage<'a> = (&'a LookbookEntry, PathBuf);

pub struct LookbookChecks;

impl StepChecks for LookbookChecks {
    fn code(&self, ctx: &StepContext, output: &StepOutput) -> WorkflowCheck {
        let loaded = reference_of::<LookbookReference>(output).and_then(|reference| {
            let book = load_book(ctx)?;
            Ok(lookbook_issues(&book, &reference))
        });
        code_check(loaded.unwrap_or_else(|message| {
            vec![WorkflowIssue::new(
                "unreadable",
                format!("không đọc được lookbook: {message}"),
                None,
            )]
        }))
    }

    fn review(&self, ctx: &StepContext, output: &StepOutput) -> Option<ReviewRequest> {
        let reference = reference_of::<LookbookReference>(output).ok()?;
        if reference.created.is_empty() {
            return None;
        }
        let book = load_book(ctx).ok()?;
        let material = load_material(ctx).ok()?;
        let text = material.chapter.text();
        let (created, existing): (Vec<&LookbookEntry>, Vec<&LookbookEntry>) = book
            .entries
            .iter()
            .partition(|entry| reference.created.contains(&entry.id));
        let prompt = REVIEW_PROMPT
            .replace("{{TITLE}}", &material.chapter.title)
            .replace("{{CHAPTER}}", &text)
            .replace(
                "{{KNOWLEDGE}}",
                &knowledge_lines(&material.knowledge, &text),
            )
            .replace("{{CREATED}}", &entry_lines(&created))
            .replace("{{EXISTING}}", &entry_lines(&existing));
        Some(ReviewRequest {
            purpose: REVIEW_PURPOSE,
            prompt,
        })
    }

    fn vision(&self, ctx: &StepContext, output: &StepOutput) -> Option<VisionRequest> {
        let reference = reference_of::<LookbookReference>(output).ok()?;
        let book = load_book(ctx).ok()?;
        let images: Vec<RenderedImage> = reference
            .rendered
            .iter()
            .filter_map(|id| book.entries.iter().find(|entry| &entry.id == id))
            .filter_map(|entry| Some((entry, rendered_image(entry)?)))
            .collect();
        if images.is_empty() {
            return None;
        }
        Some(VisionRequest {
            purpose: VISION_PURPOSE,
            batches: images.chunks(VISION_BATCH).map(vision_batch).collect(),
        })
    }
}

fn load_book(ctx: &StepContext) -> Result<LookbookBook, String> {
    let projects = ctx.host.projects().map_err(describe)?;
    LookbookWorkspace::new(projects)
        .get(ctx.job.project_id)
        .map_err(describe)?
        .ok_or_else(|| "project has no lookbook".to_string())
}

fn rendered_image(entry: &LookbookEntry) -> Option<PathBuf> {
    entry
        .variants
        .iter()
        .filter(|variant| variant.base)
        .find_map(|variant| {
            let active = variant.active?;
            let version = variant
                .versions
                .iter()
                .find(|version| version.no == active)?;
            Some(PathBuf::from(&version.path))
        })
        .filter(|path| path.is_file())
}

fn entry_lines(entries: &[&LookbookEntry]) -> String {
    listing(entries.iter().map(|entry| entry_line(entry)).collect())
}

fn target_of(id: &str) -> Option<String> {
    Some(format!("ref:{id}"))
}

fn lookbook_issues(book: &LookbookBook, reference: &LookbookReference) -> Vec<WorkflowIssue> {
    let mut issues = missing_images(book, reference);
    issues.extend(duplicates(book, reference));
    issues.extend(reference.failed.iter().map(|id| render_failed(id)));
    issues
}

fn missing_images(book: &LookbookBook, reference: &LookbookReference) -> Vec<WorkflowIssue> {
    let unrendered = unrendered_entries(book);
    reference
        .rendered
        .iter()
        .chain(
            unrendered
                .iter()
                .filter(|id| !reference.failed.contains(id)),
        )
        .filter(|id| {
            !book
                .entries
                .iter()
                .any(|entry| &entry.id == *id && rendered_image(entry).is_some())
        })
        .map(|id| {
            WorkflowIssue::new(
                "missing_image",
                format!("mục {id} chưa có ảnh đang dùng hoặc file ảnh không tồn tại"),
                target_of(id),
            )
        })
        .collect()
}

fn duplicates(book: &LookbookBook, reference: &LookbookReference) -> Vec<WorkflowIssue> {
    let mut ids = HashSet::new();
    let mut names = HashSet::new();
    let mut issues = Vec::new();
    for entry in &book.entries {
        if !ids.insert(entry.id.as_str()) {
            issues.push(WorkflowIssue::new(
                "duplicate_id",
                format!("mã mục {} bị trùng", entry.id),
                target_of(&entry.id),
            ));
        }
        let fresh = names.insert(name_key(&entry.name));
        if !fresh && reference.created.contains(&entry.id) {
            issues.push(WorkflowIssue::new(
                "duplicate_name",
                format!("tên {} bị trùng với một mục khác", entry.name),
                target_of(&entry.id),
            ));
        }
    }
    issues
}

fn render_failed(id: &str) -> WorkflowIssue {
    WorkflowIssue::new(
        "render_failed",
        format!("không vẽ được ảnh cho mục {id}"),
        target_of(id),
    )
}

fn vision_batch(batch: &[RenderedImage]) -> VisionBatch {
    let lines: Vec<String> = batch
        .iter()
        .enumerate()
        .map(|(index, (entry, _))| image_line(index + 1, entry))
        .collect();
    VisionBatch {
        prompt: VISION_PROMPT.replace("{{IMAGES}}", &lines.join("\n")),
        images: batch.iter().map(|(_, path)| path.clone()).collect(),
    }
}

fn image_line(position: usize, entry: &LookbookEntry) -> String {
    format!(
        "Image {position} → target ref:{}: {} — {}",
        entry.id, entry.name, entry.description
    )
}
