use crate::features::pipeline::jobs::lookbook::variant_target;
use crate::features::pipeline::jobs::vision::Looker;
use crate::features::pipeline::jobs::vision::VisionAsk;
use crate::features::pipeline::jobs::vision::inspect_images;
use crate::features::pipeline::models::PipelineCheck;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use std::path::PathBuf;

const VISION_PROMPT: &str = include_str!("vision.md");
const PURPOSE: &str = "lookbook vision";

pub struct Drawn {
    pub variant: LookbookVariant,
    pub path: PathBuf,
}

pub struct VisionTarget<'a> {
    pub entry: &'a LookbookEntry,
    pub drawn: &'a Drawn,
}

pub fn inspect(target: &VisionTarget, looker: &Looker) -> PipelineCheck {
    let ask = VisionAsk {
        purpose: PURPOSE,
        criteria: vision_prompt(target),
        images: vec![target.drawn.path.clone()],
    };
    inspect_images(ask, looker)
}

fn vision_prompt(target: &VisionTarget) -> String {
    VISION_PROMPT.replace(
        "{{IMAGES}}",
        &image_line(target.entry, &target.drawn.variant),
    )
}

fn image_line(entry: &LookbookEntry, variant: &LookbookVariant) -> String {
    format!(
        "Image 1 → target {}: {}",
        variant_target(&entry.id, &variant.id),
        sheet_kind(entry.kind)
    )
}

fn sheet_kind(kind: LookbookKind) -> &'static str {
    match kind {
        LookbookKind::Character => "character sheet",
        LookbookKind::Location => "location sheet",
        LookbookKind::Artifact => "artifact sheet",
    }
}
