use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::workflow::models::WorkflowCheck;
use crate::features::workflow::models::WorkflowIssue;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepOutput;
use crate::features::workflow::steps::lookbook::active_image;
use crate::features::workflow::steps::lookbook::describe;
use crate::features::workflow::steps::lookbook::read_book;
use crate::features::workflow::steps::lookbook::target_of;
use crate::features::workflow::steps::lookbook::visual::VisualReference;
use crate::features::workflow::steps::reference_of;
use crate::features::workflow::verify::plan::StepChecks;
use crate::features::workflow::verify::plan::VisionBatch;
use crate::features::workflow::verify::plan::VisionRequest;
use crate::features::workflow::verify::score::code_check;
use std::path::PathBuf;

const VISION_PROMPT: &str = include_str!("../../prompts/vision-lookbook.md");
const VISION_PURPOSE: &str = "workflow lookbook vision";

pub struct VisualChecks;

impl StepChecks for VisualChecks {
    fn code(&self, ctx: &StepContext, output: &StepOutput) -> WorkflowCheck {
        let loaded = entry_of(ctx, output).map(|entry| visual_issues(&entry));
        code_check(loaded.unwrap_or_else(|message| {
            vec![WorkflowIssue::new(
                "unreadable",
                format!("không đọc được lookbook: {message}"),
                None,
            )]
        }))
    }

    fn vision(&self, ctx: &StepContext, output: &StepOutput) -> Option<VisionRequest> {
        let entry = entry_of(ctx, output).ok()?;
        let path = rendered_image(&entry)?;
        Some(VisionRequest {
            purpose: VISION_PURPOSE,
            batches: vec![vision_batch(&entry, path)],
        })
    }
}

fn entry_of(ctx: &StepContext, output: &StepOutput) -> Result<LookbookEntry, String> {
    let reference = reference_of::<VisualReference>(output)?;
    read_book(ctx.host, ctx.job.project_id)
        .map_err(describe)?
        .entries
        .into_iter()
        .find(|entry| entry.id == reference.entry_id)
        .ok_or_else(|| format!("mục {} không còn trong lookbook", reference.entry_id))
}

fn rendered_image(entry: &LookbookEntry) -> Option<PathBuf> {
    active_image(entry).filter(|path| path.is_file())
}

fn visual_issues(entry: &LookbookEntry) -> Vec<WorkflowIssue> {
    match active_image(entry) {
        None => vec![WorkflowIssue::new(
            "no_active_version",
            format!("mục {} chưa có ảnh đang dùng", entry.id),
            target_of(&entry.id),
        )],
        Some(path) if !path.is_file() => vec![WorkflowIssue::new(
            "missing_image",
            format!("file ảnh của mục {} không tồn tại", entry.id),
            target_of(&entry.id),
        )],
        Some(_) => Vec::new(),
    }
}

fn vision_batch(entry: &LookbookEntry, path: PathBuf) -> VisionBatch {
    VisionBatch {
        prompt: VISION_PROMPT.replace("{{IMAGES}}", &image_line(entry)),
        images: vec![path],
    }
}

fn image_line(entry: &LookbookEntry) -> String {
    format!(
        "Image 1 → target ref:{}: {} — {}",
        entry.id, entry.name, entry.description
    )
}
