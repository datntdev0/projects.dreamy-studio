use crate::features::pipeline::jobs::review::code_check;
use crate::features::pipeline::jobs::vision::Looker;
use crate::features::pipeline::jobs::vision::VisionAsk;
use crate::features::pipeline::jobs::vision::inspect_images;
use crate::features::pipeline::models::PipelineCheck;
use crate::features::pipeline::models::PipelineIssue;
use crate::features::postproduction::videoeditor::catalog::image_size;
use crate::features::production::storybook::models::Beat;
use crate::features::production::storybook::rules::has_image;
use std::path::Path;
use std::path::PathBuf;

const REVIEW_PROMPT: &str = include_str!("review.md");
const VISION_PURPOSE: &str = "storybook images vision";
const RATIO_MIN: f64 = 1.3;
const RATIO_MAX: f64 = 1.95;

pub fn verify_beat(beat: &Beat, looker: &Looker) -> Vec<PipelineCheck> {
    let code = code_check(image_issue(beat).into_iter().collect());
    if !code.pass {
        return vec![code];
    }
    vec![code, inspect_images(vision_ask(beat), looker)]
}

fn image_issue(beat: &Beat) -> Option<PipelineIssue> {
    if !has_image(beat) {
        return Some(PipelineIssue::new(
            "missing_image",
            format!("beat {} chưa có ảnh", beat.no),
            Some(beat.target()),
        ));
    }
    aspect_issue(beat, Path::new(beat.image.as_deref()?))
}

fn aspect_issue(beat: &Beat, path: &Path) -> Option<PipelineIssue> {
    let message = match image_size(path) {
        Some((width, height)) if height > 0 => {
            let ratio = f64::from(width) / f64::from(height);
            if (RATIO_MIN..=RATIO_MAX).contains(&ratio) {
                return None;
            }
            format!(
                "ảnh beat {} sai tỉ lệ khung hình ({width}x{height})",
                beat.no
            )
        }
        _ => format!("không đọc được kích thước ảnh beat {}", beat.no),
    };
    Some(PipelineIssue::new("aspect", message, Some(beat.target())))
}

fn vision_ask<'a>(beat: &Beat) -> VisionAsk<'a> {
    VisionAsk {
        purpose: VISION_PURPOSE,
        criteria: REVIEW_PROMPT.replace("{{IMAGES}}", &image_line(beat)),
        images: beat.image.iter().map(PathBuf::from).collect(),
    }
}

fn image_line(beat: &Beat) -> String {
    format!("Image 1 → target {}", beat.target())
}
