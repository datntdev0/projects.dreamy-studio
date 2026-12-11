use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use crate::features::workflow::models::WorkflowCheck;
use crate::features::workflow::models::WorkflowIssue;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepOutput;
use crate::features::workflow::steps::lookbook::active_image;
use crate::features::workflow::steps::lookbook::base_variant;
use crate::features::workflow::steps::lookbook::describe;
use crate::features::workflow::steps::lookbook::read_book;
use crate::features::workflow::steps::lookbook::resolved_style_of;
use crate::features::workflow::steps::lookbook::target_of;
use crate::features::workflow::steps::lookbook::variant_of;
use crate::features::workflow::steps::lookbook::variant_target;
use crate::features::workflow::steps::lookbook::variant_text;
use crate::features::workflow::steps::lookbook::visual::VisualReference;
use crate::features::workflow::steps::reference_of;
use crate::features::workflow::verify::plan::StepChecks;
use crate::features::workflow::verify::plan::VisionBatch;
use crate::features::workflow::verify::plan::VisionRequest;
use crate::features::workflow::verify::score::code_check;
use std::path::PathBuf;

const VISION_PROMPT: &str = include_str!("../../prompts/vision-lookbook.md");
const VISION_PURPOSE: &str = "workflow lookbook vision";

struct Drawn<'a> {
    variant: &'a LookbookVariant,
    path: PathBuf,
}

pub struct VisualChecks;

impl StepChecks for VisualChecks {
    fn code(&self, ctx: &StepContext, output: &StepOutput) -> WorkflowCheck {
        let loaded =
            loaded_of(ctx, output).map(|(entry, reference)| visual_issues(&entry, &reference));
        code_check(loaded.unwrap_or_else(|message| {
            vec![WorkflowIssue::new(
                "unreadable",
                format!("không đọc được lookbook: {message}"),
                None,
            )]
        }))
    }

    fn vision(&self, ctx: &StepContext, output: &StepOutput) -> Option<VisionRequest> {
        let (entry, reference) = loaded_of(ctx, output).ok()?;
        let drawn = drawn_images(&entry, &reference);
        if drawn.is_empty() {
            return None;
        }
        let style = resolved_style_of(ctx).ok()?;
        Some(VisionRequest {
            purpose: VISION_PURPOSE,
            batches: vec![vision_batch(&entry, drawn, &style.text)],
        })
    }
}

fn loaded_of(
    ctx: &StepContext,
    output: &StepOutput,
) -> Result<(LookbookEntry, VisualReference), String> {
    let reference = reference_of::<VisualReference>(output)?;
    let entry = read_book(ctx.host, ctx.job.project_id)
        .map_err(describe)?
        .entries
        .into_iter()
        .find(|entry| entry.id == reference.entry_id)
        .ok_or_else(|| format!("mục {} không còn trong lookbook", reference.entry_id))?;
    Ok((entry, reference))
}

fn drawn_images<'a>(entry: &'a LookbookEntry, reference: &VisualReference) -> Vec<Drawn<'a>> {
    let mut drawn: Vec<Drawn> = reference
        .images
        .iter()
        .filter_map(|image| variant_of(entry, &image.variant_id))
        .filter_map(drawn_of)
        .collect();
    let has_base = drawn.iter().any(|image| image.variant.base);
    if !drawn.is_empty()
        && !has_base
        && let Some(base) = base_variant(entry).and_then(drawn_of)
    {
        drawn.insert(0, base);
    }
    drawn
}

fn drawn_of(variant: &LookbookVariant) -> Option<Drawn<'_>> {
    let path = active_image(variant).filter(|path| path.is_file())?;
    Some(Drawn { variant, path })
}

fn visual_issues(entry: &LookbookEntry, reference: &VisualReference) -> Vec<WorkflowIssue> {
    if reference.images.is_empty() {
        return vec![WorkflowIssue::new(
            "no_images",
            format!("mục {} chưa vẽ ảnh nào", entry.id),
            target_of(&entry.id),
        )];
    }
    reference
        .images
        .iter()
        .filter_map(|image| image_issue(entry, &image.variant_id))
        .collect()
}

fn image_issue(entry: &LookbookEntry, variant_id: &str) -> Option<WorkflowIssue> {
    let target = Some(variant_target(&entry.id, variant_id));
    let Some(variant) = variant_of(entry, variant_id) else {
        return Some(WorkflowIssue::new(
            "missing_variant",
            format!("biến thể {variant_id} của mục {} không còn", entry.id),
            target,
        ));
    };
    match active_image(variant) {
        None => Some(WorkflowIssue::new(
            "no_active_version",
            format!(
                "biến thể {} của mục {} chưa có ảnh đang dùng",
                variant.name, entry.id
            ),
            target,
        )),
        Some(path) if !path.is_file() => Some(WorkflowIssue::new(
            "missing_image",
            format!(
                "file ảnh biến thể {} của mục {} không tồn tại",
                variant.name, entry.id
            ),
            target,
        )),
        Some(_) => None,
    }
}

fn vision_batch(entry: &LookbookEntry, drawn: Vec<Drawn>, style: &str) -> VisionBatch {
    let lines: Vec<String> = drawn
        .iter()
        .enumerate()
        .map(|(index, image)| image_line(entry, index + 1, image.variant))
        .collect();
    VisionBatch {
        prompt: VISION_PROMPT
            .replace("{{STYLE}}", style)
            .replace("{{IMAGES}}", &lines.join("\n")),
        images: drawn.into_iter().map(|image| image.path).collect(),
    }
}

fn image_line(entry: &LookbookEntry, number: usize, variant: &LookbookVariant) -> String {
    format!(
        "Image {number} → target {}: {} — {} [{}]",
        variant_target(&entry.id, &variant.id),
        entry.name,
        entry.description,
        image_role(entry.kind, variant)
    )
}

fn image_role(kind: LookbookKind, variant: &LookbookVariant) -> String {
    match (kind, variant.base) {
        (LookbookKind::Character, true) => "character base sheet".to_string(),
        (LookbookKind::Character, false) => format!("outfit variant: {}", variant_text(variant)),
        (LookbookKind::Location, true) => "location base lineart sheet".to_string(),
        (LookbookKind::Location, false) => {
            format!("location look variant: {}", variant_text(variant))
        }
        (LookbookKind::Artifact, true) => "artifact sheet".to_string(),
        (LookbookKind::Artifact, false) => format!("artifact variant: {}", variant_text(variant)),
    }
}
