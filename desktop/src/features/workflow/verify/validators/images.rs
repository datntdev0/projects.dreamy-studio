use crate::features::postproduction::videoeditor::catalog::image_size;
use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::production::storybook::files::StorybookFiles;
use crate::features::production::storybook::models::Beat;
use crate::features::production::storybook::models::BeatSheet;
use crate::features::production::storybook::rules::beat_characters;
use crate::features::production::storybook::rules::has_image;
use crate::features::workflow::models::WorkflowCheck;
use crate::features::workflow::models::WorkflowIssue;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepOutput;
use crate::features::workflow::steps::images::ImagesReference;
use crate::features::workflow::steps::images::lookbook_of;
use crate::features::workflow::steps::project_dir;
use crate::features::workflow::steps::reference_of;
use crate::features::workflow::verify::plan::StepChecks;
use crate::features::workflow::verify::plan::VisionBatch;
use crate::features::workflow::verify::plan::VisionRequest;
use crate::features::workflow::verify::score::code_check;
use std::path::Path;
use std::path::PathBuf;

const REVIEW_IMAGES: &str = include_str!("../../prompts/review-images.md");
const VISION_PURPOSE: &str = "workflow images vision";
const BATCH_SIZE: usize = 4;
const RATIO_MIN: f64 = 1.3;
const RATIO_MAX: f64 = 1.95;

pub struct ImagesChecks;

impl StepChecks for ImagesChecks {
    fn code(&self, ctx: &StepContext, output: &StepOutput) -> WorkflowCheck {
        let reference = reference_of::<ImagesReference>(output).unwrap_or_default();
        let issues = match sheet_of(ctx) {
            Ok(sheet) => sheet_issues(&sheet, &reference),
            Err(message) => vec![WorkflowIssue::new("no_sheet", message, None)],
        };
        code_check(issues)
    }

    fn vision(&self, ctx: &StepContext, output: &StepOutput) -> Option<VisionRequest> {
        let reference = reference_of::<ImagesReference>(output).ok()?;
        let sheet = sheet_of(ctx).ok()?;
        let book = lookbook_of(ctx).ok()?;
        let beats: Vec<&Beat> = sheet
            .beats
            .iter()
            .filter(|beat| reference.rendered.contains(&beat.no) && has_image(beat))
            .collect();
        if beats.is_empty() {
            return None;
        }
        let batches = beats
            .chunks(BATCH_SIZE)
            .map(|chunk| batch_of(&book, chunk))
            .collect();
        Some(VisionRequest {
            purpose: VISION_PURPOSE,
            batches,
        })
    }
}

fn sheet_of(ctx: &StepContext) -> Result<BeatSheet, String> {
    let dir = project_dir(ctx).map_err(|_| "không mở được thư mục dự án".to_string())?;
    StorybookFiles::new(&dir)
        .read_sheet(&ctx.job.chapter().id)
        .map_err(|error| error.to_string())?
        .ok_or_else(|| "chương chưa có beat".to_string())
}

fn sheet_issues(sheet: &BeatSheet, reference: &ImagesReference) -> Vec<WorkflowIssue> {
    sheet
        .beats
        .iter()
        .filter_map(|beat| beat_issue(beat, reference))
        .collect()
}

fn beat_issue(beat: &Beat, reference: &ImagesReference) -> Option<WorkflowIssue> {
    let target = Some(beat.target());
    if reference.failed.contains(&beat.no) {
        return Some(WorkflowIssue::new(
            "render_failed",
            format!("beat {} vẽ ảnh thất bại", beat.no),
            target,
        ));
    }
    if !has_image(beat) {
        return Some(WorkflowIssue::new(
            "missing_image",
            format!("beat {} chưa có ảnh", beat.no),
            target,
        ));
    }
    let path = beat.image.as_deref()?;
    aspect_issue(beat, Path::new(path))
}

fn aspect_issue(beat: &Beat, path: &Path) -> Option<WorkflowIssue> {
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
    Some(WorkflowIssue::new("aspect", message, Some(beat.target())))
}

fn batch_of(book: &LookbookBook, beats: &[&Beat]) -> VisionBatch {
    let lines: Vec<String> = beats
        .iter()
        .enumerate()
        .map(|(position, beat)| image_line(book, position + 1, beat))
        .collect();
    VisionBatch {
        prompt: REVIEW_IMAGES.replace("{{IMAGES}}", &lines.join("\n")),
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
