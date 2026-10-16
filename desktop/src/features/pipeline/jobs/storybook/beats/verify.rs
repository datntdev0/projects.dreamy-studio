use crate::features::pipeline::jobs::lookbook::batch::listing;
use crate::features::pipeline::jobs::review::Reviewer;
use crate::features::pipeline::jobs::review::code_check;
use crate::features::pipeline::jobs::review::review;
use crate::features::pipeline::jobs::storybook::beats::sheet::BeatSource;
use crate::features::pipeline::jobs::storybook::beats::sheet::BlockIndex;
use crate::features::pipeline::jobs::storybook::beats::sheet::MAX_BEAT_RATIO;
use crate::features::pipeline::jobs::storybook::beats::sheet::MIN_BEAT_RATIO;
use crate::features::pipeline::jobs::storybook::beats::sheet::beat_range;
use crate::features::pipeline::jobs::storybook::beats::sheet::lookbook_lines;
use crate::features::pipeline::jobs::storybook::beats::sheet::seconds_of;
use crate::features::pipeline::models::PipelineCheck;
use crate::features::pipeline::models::PipelineIssue;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::production::storybook::models::Beat;
use crate::features::production::storybook::models::BeatSheet;
use crate::features::production::storybook::rules::chosen_variant;
use crate::features::production::storybook::rules::foreign_variants;
use crate::features::production::storybook::rules::outfit_gaps;
use crate::features::production::storybook::timing::ChapterTiming;
use std::collections::HashSet;

const REVIEW_PROMPT: &str = include_str!("review.md");
const REVIEW_PURPOSE: &str = "storybook beats review";
const OUT_OF_RANGE_SHARE: f64 = 0.2;
const BEAT_TEXT_LIMIT: usize = 400;

pub struct Verification<'a> {
    pub sheet: Option<&'a BeatSheet>,
    pub source: &'a BeatSource,
    pub beat_seconds: u32,
}

pub fn verify(target: &Verification, reviewer: &Reviewer) -> Vec<PipelineCheck> {
    let Some(sheet) = target.sheet else {
        return vec![code_check(vec![PipelineIssue::new(
            "coverage",
            "không tạo được beat hợp lệ từ câu trả lời",
            None,
        )])];
    };
    let mut checks = vec![code_check(beat_issues(
        sheet,
        target.source,
        target.beat_seconds,
    ))];
    if checks[0].pass {
        let prompt = review_prompt(sheet, target.source);
        checks.push(review(reviewer, REVIEW_PURPOSE, &prompt));
    }
    checks
}

fn review_prompt(sheet: &BeatSheet, source: &BeatSource) -> String {
    let blocks = source.blocks();
    let beats: Vec<String> = sheet
        .beats
        .iter()
        .map(|beat| beat_section(beat, source, &blocks))
        .collect();
    REVIEW_PROMPT
        .replace("{{LOOKBOOK}}", &lookbook_lines(&source.lookbook))
        .replace("{{BEATS}}", &beats.join("\n\n"))
}

fn beat_issues(sheet: &BeatSheet, source: &BeatSource, target_seconds: u32) -> Vec<PipelineIssue> {
    let mut issues = coverage_issues(sheet, &source.timing);
    issues.extend(
        sheet
            .beats
            .iter()
            .flat_map(|beat| content_issues(beat, &source.lookbook)),
    );
    issues.extend(length_issues(sheet, &source.timing, target_seconds));
    issues
}

fn issue(code: &str, message: String, beat: &Beat) -> PipelineIssue {
    PipelineIssue::new(code, message, Some(beat.target()))
}

fn coverage_issues(sheet: &BeatSheet, timing: &ChapterTiming) -> Vec<PipelineIssue> {
    let Some(last_beat) = sheet.beats.last() else {
        return vec![PipelineIssue::new(
            "coverage",
            "danh sách beat đang trống",
            None,
        )];
    };
    let mut cursor = 0;
    let mut issues = Vec::new();
    for beat in &sheet.beats {
        match beat_range(timing, beat) {
            Some((first, last)) if first == cursor && last >= first => cursor = last + 1,
            Some((_, last)) => {
                issues.push(issue(
                    "coverage",
                    format!(
                        "beat {} không nối liền với beat trước hoặc chồng lấn ({}–{})",
                        beat.no, beat.from, beat.to
                    ),
                    beat,
                ));
                cursor = last + 1;
            }
            None => issues.push(issue(
                "coverage",
                format!("beat {} trỏ tới đoạn không có trong chương", beat.no),
                beat,
            )),
        }
    }
    if cursor < timing.blocks.len() {
        issues.push(issue(
            "coverage",
            "các beat chưa phủ hết đoạn đọc của chương".to_string(),
            last_beat,
        ));
    }
    issues
}

fn content_issues(beat: &Beat, lookbook: &[LookbookEntry]) -> Vec<PipelineIssue> {
    let known: HashSet<&str> = lookbook.iter().map(|entry| entry.id.as_str()).collect();
    let unknown: Vec<&str> = beat
        .characters
        .iter()
        .map(String::as_str)
        .chain(beat.location.as_deref())
        .filter(|id| !known.contains(id))
        .collect();
    let mut issues = Vec::new();
    if !unknown.is_empty() {
        issues.push(issue(
            "unknown_ref",
            format!(
                "beat {} dùng mã lookbook không tồn tại: {}",
                beat.no,
                unknown.join(", ")
            ),
            beat,
        ));
    }
    let wrong = foreign_variants(&beat.variants, lookbook);
    if !wrong.is_empty() {
        issues.push(issue(
            "unknown_variant",
            format!(
                "beat {} dùng mã variant không thuộc entry tương ứng: {}",
                beat.no,
                wrong.join(", ")
            ),
            beat,
        ));
    }
    issues.extend(outfit_issues(beat, lookbook));
    if beat.prompt.trim().is_empty() {
        issues.push(issue(
            "empty_prompt",
            format!("beat {} chưa có prompt vẽ", beat.no),
            beat,
        ));
    }
    issues
}

fn outfit_issues(beat: &Beat, lookbook: &[LookbookEntry]) -> Vec<PipelineIssue> {
    let gaps = outfit_gaps(lookbook, &beat.characters, &beat.variants);
    let mut issues = Vec::new();
    if !gaps.unchosen.is_empty() {
        issues.push(issue(
            "base_variant",
            format!(
                "beat {} để nhân vật dùng bản base thay vì outfit: {}",
                beat.no,
                gaps.unchosen.join(", ")
            ),
            beat,
        ));
    }
    if !gaps.missing.is_empty() {
        issues.push(issue(
            "missing_outfit",
            format!(
                "beat {} có nhân vật chưa có outfit nào trong lookbook: {}",
                beat.no,
                gaps.missing.join(", ")
            ),
            beat,
        ));
    }
    issues
}

fn is_out_of_range(beat: &Beat, timing: &ChapterTiming, target_seconds: u32) -> bool {
    let multiple = beat_range(timing, beat).is_some_and(|(first, last)| last > first);
    let target = f64::from(target_seconds);
    let duration = seconds_of(beat.duration_ms());
    multiple && (duration < target * MIN_BEAT_RATIO || duration > target * MAX_BEAT_RATIO)
}

fn length_issues(
    sheet: &BeatSheet,
    timing: &ChapterTiming,
    target_seconds: u32,
) -> Vec<PipelineIssue> {
    let out_of_range: Vec<&Beat> = sheet
        .beats
        .iter()
        .filter(|beat| is_out_of_range(beat, timing, target_seconds))
        .collect();
    if out_of_range.len() as f64 <= sheet.beats.len() as f64 * OUT_OF_RANGE_SHARE {
        return Vec::new();
    }
    out_of_range
        .into_iter()
        .map(|beat| {
            issue(
                "beat_length",
                format!(
                    "beat {} dài {:.1}s, lệch nhiều so với mục tiêu {target_seconds}s",
                    beat.no,
                    seconds_of(beat.duration_ms())
                ),
                beat,
            )
        })
        .collect()
}

fn truncated(text: &str) -> String {
    if text.chars().count() <= BEAT_TEXT_LIMIT {
        return text.to_string();
    }
    let head: String = text.chars().take(BEAT_TEXT_LIMIT).collect();
    format!("{head}…")
}

fn beat_text(beat: &Beat, timing: &ChapterTiming, blocks: &BlockIndex) -> String {
    let Some((first, last)) = beat_range(timing, beat) else {
        return String::new();
    };
    let texts: Vec<&str> = timing.blocks[first..=last.max(first)]
        .iter()
        .filter_map(|time| blocks.get(time.id.as_str()))
        .map(|block| block.text.as_str())
        .collect();
    truncated(&texts.join(" "))
}

fn label_of(lookbook: &[LookbookEntry], id: &str, beat: &Beat) -> String {
    let Some(entry) = lookbook.iter().find(|entry| entry.id == id) else {
        return id.to_string();
    };
    match chosen_variant(entry, &beat.variants) {
        Some(variant) => format!(
            "{} ({id}) in variant {} ({})",
            entry.name, variant.name, variant.id
        ),
        None => format!("{} ({id})", entry.name),
    }
}

fn beat_section(beat: &Beat, source: &BeatSource, blocks: &BlockIndex) -> String {
    let characters: Vec<String> = beat
        .characters
        .iter()
        .map(|id| label_of(&source.lookbook, id, beat))
        .collect();
    let location = beat.location.as_deref().map_or_else(
        || "none".to_string(),
        |id| label_of(&source.lookbook, id, beat),
    );
    format!(
        "Beat {} ({}–{}, {:.1}s)
Text: {}
Characters: {}
Location: {location}
Picture prompt: {}",
        beat.no,
        beat.from,
        beat.to,
        seconds_of(beat.duration_ms()),
        beat_text(beat, &source.timing, blocks),
        listing(characters),
        beat.prompt
    )
}

#[cfg(test)]
#[path = "../../../../../../test/features/pipeline/jobs/storybook/beats/verify.test.rs"]
mod tests;
