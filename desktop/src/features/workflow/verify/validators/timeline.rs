use crate::features::postproduction::videoeditor::assemble::NARRATION_TRACK;
use crate::features::postproduction::videoeditor::assemble::PICTURE_TRACK;
use crate::features::postproduction::videoeditor::models::EncoderClip;
use crate::features::postproduction::videoeditor::models::EncoderTimeline;
use crate::features::postproduction::videoeditor::service::EncoderWorkspace;
use crate::features::production::storybook::models::Beat;
use crate::features::workflow::models::WorkflowCheck;
use crate::features::workflow::models::WorkflowIssue;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepOutput;
use crate::features::workflow::steps::project_dir;
use crate::features::workflow::steps::timeline::ReadyChapter;
use crate::features::workflow::steps::timeline::narration_media;
use crate::features::workflow::steps::timeline::picture_media;
use crate::features::workflow::steps::timeline::ready_chapters;
use crate::features::workflow::verify::plan::StepChecks;
use crate::features::workflow::verify::score::code_check;
use std::collections::HashSet;

const TOLERANCE_MS: i64 = 1;

pub struct TimelineChecks;

impl StepChecks for TimelineChecks {
    fn code(&self, ctx: &StepContext, _output: &StepOutput) -> WorkflowCheck {
        let issues = timeline_issues(ctx).unwrap_or_else(|message| {
            vec![WorkflowIssue::new("timeline_unreadable", message, None)]
        });
        code_check(issues)
    }
}

fn timeline_issues(ctx: &StepContext) -> Result<Vec<WorkflowIssue>, String> {
    let dir = project_dir(ctx).map_err(|_| "không mở được thư mục dự án".to_string())?;
    let ready = ready_chapters(&dir, &ctx.job.chapters);
    if ready.is_empty() {
        return Err("chưa có chương nào đủ audio và ảnh".to_string());
    }
    let projects = ctx.host.projects().map_err(|error| error.to_string())?;
    let workspace = EncoderWorkspace::new(projects);
    let project_id = ctx.job.project_id;
    let timeline = workspace
        .get(project_id)
        .map_err(|error| error.to_string())?
        .ok_or_else(|| "chưa có timeline".to_string())?;
    let catalog: HashSet<String> = workspace
        .media(project_id)
        .map_err(|error| error.to_string())?
        .into_iter()
        .map(|media| media.id)
        .collect();
    Ok(ready
        .iter()
        .flat_map(|chapter| chapter_issues(project_id, chapter, &timeline, &catalog))
        .collect())
}

fn chapter_issues(
    project_id: i64,
    ready: &ReadyChapter,
    timeline: &EncoderTimeline,
    catalog: &HashSet<String>,
) -> Vec<WorkflowIssue> {
    let media_id = narration_media(project_id, &ready.chapter.id);
    let narration = narration_clips(timeline, &media_id);
    let mut issues = narration_issues(&narration, ready.timing.total_ms);
    if let Some(voice) = narration.first() {
        issues.extend(picture_issues(timeline, ready, voice.start_ms));
    }
    issues.extend(media_issues(timeline, ready, &media_id, catalog));
    issues
}

fn narration_clips<'a>(timeline: &'a EncoderTimeline, media_id: &str) -> Vec<&'a EncoderClip> {
    timeline
        .clips
        .iter()
        .filter(|clip| clip.track_id == NARRATION_TRACK && clip.media_id == media_id)
        .collect()
}

fn narration_issues(narration: &[&EncoderClip], total_ms: i64) -> Vec<WorkflowIssue> {
    match narration {
        [voice] if (voice.duration_ms - total_ms).abs() <= TOLERANCE_MS => Vec::new(),
        [voice] => vec![WorkflowIssue::new(
            "narration_length",
            format!(
                "clip lời đọc dài {} ms, chương dài {total_ms} ms",
                voice.duration_ms
            ),
            None,
        )],
        _ => vec![WorkflowIssue::new(
            "narration_count",
            format!("timeline có {} clip lời đọc, cần đúng 1", narration.len()),
            None,
        )],
    }
}

fn picture_issues(
    timeline: &EncoderTimeline,
    ready: &ReadyChapter,
    offset: i64,
) -> Vec<WorkflowIssue> {
    let mut issues = Vec::new();
    let mut placed: Vec<(&Beat, &EncoderClip)> = Vec::new();
    for beat in &ready.sheet.beats {
        match picture_clip_of(timeline, beat) {
            Some(clip) => placed.push((beat, clip)),
            None => issues.push(beat_issue("missing_clip", "chưa có clip ảnh", beat)),
        }
    }
    placed.sort_by_key(|(_, clip)| clip.start_ms);
    let mut cursor = offset;
    for (beat, clip) in &placed {
        if let Some(issue) = tiling_issue(beat, clip, cursor) {
            issues.push(issue);
        }
        cursor = clip.start_ms + clip.duration_ms;
    }
    let end = offset + ready.timing.total_ms;
    if let Some(issue) = ending_issue(&placed, cursor, end) {
        issues.push(issue);
    }
    issues
}

fn picture_clip_of<'a>(timeline: &'a EncoderTimeline, beat: &Beat) -> Option<&'a EncoderClip> {
    let media_id = picture_media(beat);
    timeline
        .clips
        .iter()
        .find(|clip| clip.track_id == PICTURE_TRACK && clip.media_id == media_id)
}

fn tiling_issue(beat: &Beat, clip: &EncoderClip, cursor: i64) -> Option<WorkflowIssue> {
    if clip.start_ms > cursor + TOLERANCE_MS {
        Some(beat_issue("gap", "hở khoảng trống trước ảnh", beat))
    } else if clip.start_ms < cursor - TOLERANCE_MS {
        Some(beat_issue("overlap", "ảnh chồng lên ảnh trước", beat))
    } else {
        None
    }
}

fn ending_issue(placed: &[(&Beat, &EncoderClip)], cursor: i64, end: i64) -> Option<WorkflowIssue> {
    let (last, _) = placed.last()?;
    if cursor < end - TOLERANCE_MS {
        Some(beat_issue("gap", "ảnh cuối kết thúc sớm hơn lời đọc", last))
    } else if cursor > end + TOLERANCE_MS {
        Some(beat_issue("overlap", "ảnh cuối kéo dài quá lời đọc", last))
    } else {
        None
    }
}

fn media_issues(
    timeline: &EncoderTimeline,
    ready: &ReadyChapter,
    narration_id: &str,
    catalog: &HashSet<String>,
) -> Vec<WorkflowIssue> {
    let mut issues = Vec::new();
    if !narration_clips(timeline, narration_id).is_empty() && !catalog.contains(narration_id) {
        issues.push(WorkflowIssue::new(
            "missing_media",
            "không tìm thấy audio lời đọc của chương trong thư viện media",
            None,
        ));
    }
    for beat in &ready.sheet.beats {
        let used = picture_clip_of(timeline, beat).is_some();
        if used && !catalog.contains(&picture_media(beat)) {
            issues.push(beat_issue(
                "missing_media",
                "ảnh không có trong thư viện media",
                beat,
            ));
        }
    }
    issues
}

fn beat_issue(code: &str, message: &str, beat: &Beat) -> WorkflowIssue {
    WorkflowIssue::new(
        code,
        format!("beat {}: {message}", beat.no),
        Some(beat.target()),
    )
}
