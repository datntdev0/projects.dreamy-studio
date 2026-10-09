use crate::features::pipeline::jobs::lookbook::batch::variant_text;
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
    pub drawn: &'a [Drawn],
    pub style: &'a str,
}

pub fn inspect(target: &VisionTarget, looker: &Looker) -> PipelineCheck {
    let ask = VisionAsk {
        purpose: PURPOSE,
        criteria: vision_prompt(target),
        images: target
            .drawn
            .iter()
            .map(|image| image.path.clone())
            .collect(),
    };
    inspect_images(ask, looker)
}

fn vision_prompt(target: &VisionTarget) -> String {
    let lines: Vec<String> = target
        .drawn
        .iter()
        .enumerate()
        .map(|(index, image)| image_line(target.entry, index + 1, &image.variant))
        .collect();
    VISION_PROMPT
        .replace("{{STYLE}}", target.style)
        .replace("{{IMAGES}}", &lines.join("\n"))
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
