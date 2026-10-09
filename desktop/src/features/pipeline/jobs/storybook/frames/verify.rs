use crate::features::pipeline::jobs::review::code_check;
use crate::features::pipeline::jobs::vision::Looker;
use crate::features::pipeline::jobs::vision::VisionAsk;
use crate::features::pipeline::jobs::vision::inspect_images;
use crate::features::pipeline::models::PipelineCheck;
use crate::features::pipeline::models::PipelineIssue;
use crate::features::postproduction::videoeditor::catalog::image_size;
use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::production::storybook::models::Beat;
use crate::features::production::storybook::models::BeatSheet;
use crate::features::production::storybook::rules::beat_characters;
use crate::features::production::storybook::rules::has_image;
use std::path::Path;
use std::path::PathBuf;

const REVIEW_PROMPT: &str = include_str!("review.md");
const VISION_PURPOSE: &str = "storybook images vision";
const BATCH_SIZE: usize = 4;
const RATIO_MIN: f64 = 1.3;
const RATIO_MAX: f64 = 1.95;

pub struct FrameReview<'a> {
    pub sheet: &'a BeatSheet,
    pub book: &'a LookbookBook,
    pub drawn: &'a [u32],
    pub failed: &'a [(u32, String)],
}

pub fn verify(review: &FrameReview, looker: &Looker) -> Vec<PipelineCheck> {
    let mut issues: Vec<PipelineIssue> = review
        .failed
        .iter()
        .filter_map(|(no, error)| failed_issue(review.sheet, *no, error))
        .collect();
    let drawn: Vec<&Beat> = review
        .sheet
        .beats
        .iter()
        .filter(|beat| review.drawn.contains(&beat.no))
        .collect();
    let mut checked: Vec<&Beat> = Vec::new();
    for beat in drawn {
        match image_issue(beat) {
            Some(issue) => issues.push(issue),
            None => checked.push(beat),
        }
    }
    let mut checks = vec![code_check(issues)];
    checks.extend(
        checked
            .chunks(BATCH_SIZE)
            .map(|chunk| inspect_images(vision_ask(review.book, chunk), looker)),
    );
    checks
}

fn failed_issue(sheet: &BeatSheet, no: u32, error: &str) -> Option<PipelineIssue> {
    let beat = sheet.beats.iter().find(|beat| beat.no == no)?;
    Some(PipelineIssue::new(
        "render_failed",
        format!("beat {no} vẽ ảnh thất bại: {error}"),
        Some(beat.target()),
    ))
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

fn vision_ask<'a>(book: &LookbookBook, beats: &[&Beat]) -> VisionAsk<'a> {
    let lines: Vec<String> = beats
        .iter()
        .enumerate()
        .map(|(position, beat)| image_line(book, position + 1, beat))
        .collect();
    VisionAsk {
        purpose: VISION_PURPOSE,
        criteria: REVIEW_PROMPT.replace("{{IMAGES}}", &lines.join("\n")),
        images: beats
            .iter()
            .filter_map(|beat| beat.image.as_deref().map(PathBuf::from))
            .collect(),
    }
}

fn image_line(book: &LookbookBook, number: usize, beat: &Beat) -> String {
    let cast: Vec<String> = beat_characters(book, beat)
        .into_iter()
        .map(|entry| format!("{} — {}", entry.name, entry.description.trim()))
        .collect();
    let cast = if cast.is_empty() {
        "none".to_string()
    } else {
        cast.join("; ")
    };
    format!(
        "Image {number} → target {}: {}; characters: {cast}; shot {}",
        beat.target(),
        beat.summary,
        beat.shot
    )
}
