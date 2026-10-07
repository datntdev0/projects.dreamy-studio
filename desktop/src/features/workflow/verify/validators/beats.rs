use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::production::storybook::files::StorybookFiles;
use crate::features::production::storybook::models::Beat;
use crate::features::production::storybook::models::BeatSheet;
use crate::features::production::storybook::timing::ChapterTiming;
use crate::features::production::storybook::timing::chapter_timing;
use crate::features::workflow::models::WorkflowCheck;
use crate::features::workflow::models::WorkflowIssue;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepOutput;
use crate::features::workflow::steps::beats::MAX_BEAT_RATIO;
use crate::features::workflow::steps::beats::MIN_BEAT_RATIO;
use crate::features::workflow::steps::beats::beat_range;
use crate::features::workflow::steps::beats::blocks_by_id;
use crate::features::workflow::steps::beats::chapter_script;
use crate::features::workflow::steps::beats::lookbook_entries;
use crate::features::workflow::steps::beats::lookbook_lines;
use crate::features::workflow::steps::beats::seconds_of;
use crate::features::workflow::steps::lookbook::describe;
use crate::features::workflow::steps::lookbook::listing;
use crate::features::workflow::verify::plan::ReviewRequest;
use crate::features::workflow::verify::plan::StepChecks;
use crate::features::workflow::verify::score::code_check;
use std::collections::HashMap;
use std::collections::HashSet;

const REVIEW_PROMPT: &str = include_str!("../../prompts/review-beats.md");
const REVIEW_PURPOSE: &str = "workflow beats review";
const OUT_OF_RANGE_SHARE: f64 = 0.2;
const BEAT_TEXT_LIMIT: usize = 400;

type BlockIndex<'a> = HashMap<&'a str, &'a ScriptBlock>;

struct Loaded {
    sheet: BeatSheet,
    timing: ChapterTiming,
    lookbook: Vec<LookbookEntry>,
}

pub struct BeatsChecks;

impl StepChecks for BeatsChecks {
    fn code(&self, ctx: &StepContext, _output: &StepOutput) -> WorkflowCheck {
        let issues = load(ctx)
            .map(|loaded| beat_issues(&loaded, ctx.job.beat_seconds))
            .unwrap_or_else(|message| {
                vec![WorkflowIssue::new(
                    "unreadable",
                    format!("không đọc được danh sách beat: {message}"),
                    None,
                )]
            });
        code_check(issues)
    }

    fn review(&self, ctx: &StepContext, _output: &StepOutput) -> Option<ReviewRequest> {
        let loaded = load(ctx).ok()?;
        let script = chapter_script(ctx).ok()?;
        let blocks = blocks_by_id(&script.unit);
        let beats: Vec<String> = loaded
            .sheet
            .beats
            .iter()
            .map(|beat| beat_section(beat, &loaded, &blocks))
            .collect();
        let prompt = REVIEW_PROMPT
            .replace("{{LOOKBOOK}}", &lookbook_lines(&loaded.lookbook))
            .replace("{{BEATS}}", &beats.join("\n\n"));
        Some(ReviewRequest {
            purpose: REVIEW_PURPOSE,
            prompt,
        })
    }
}

fn load(ctx: &StepContext) -> Result<Loaded, String> {
    let projects = ctx.host.projects().map_err(describe)?;
    let dir = projects.project_dir(ctx.job.project_id).map_err(describe)?;
    let chapter_id = ctx.job.chapter().id.as_str();
    let sheet = StorybookFiles::new(&dir)
        .read_sheet(chapter_id)
        .map_err(describe)?
        .ok_or("chưa có beat nào được lưu")?;
    let timing = chapter_timing(&dir, chapter_id)
        .map_err(describe)?
        .ok_or("chương chưa có đủ audio")?;
    let lookbook = lookbook_entries(ctx)?;
    Ok(Loaded {
        sheet,
        timing,
        lookbook,
    })
}

fn beat_issues(loaded: &Loaded, target_seconds: u32) -> Vec<WorkflowIssue> {
    let mut issues = coverage_issues(&loaded.sheet, &loaded.timing);
    issues.extend(
        loaded
            .sheet
            .beats
            .iter()
            .flat_map(|beat| content_issues(beat, &loaded.lookbook)),
    );
    issues.extend(length_issues(loaded, target_seconds));
    issues
}

fn issue(code: &str, message: String, beat: &Beat) -> WorkflowIssue {
    WorkflowIssue::new(code, message, Some(beat.target()))
}

fn coverage_issues(sheet: &BeatSheet, timing: &ChapterTiming) -> Vec<WorkflowIssue> {
    let Some(last_beat) = sheet.beats.last() else {
        return vec![WorkflowIssue::new(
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

fn content_issues(beat: &Beat, lookbook: &[LookbookEntry]) -> Vec<WorkflowIssue> {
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
    if beat.prompt.trim().is_empty() {
        issues.push(issue(
            "empty_prompt",
            format!("beat {} chưa có prompt vẽ", beat.no),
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

fn length_issues(loaded: &Loaded, target_seconds: u32) -> Vec<WorkflowIssue> {
    let beats = &loaded.sheet.beats;
    let out_of_range: Vec<&Beat> = beats
        .iter()
        .filter(|beat| is_out_of_range(beat, &loaded.timing, target_seconds))
        .collect();
    if out_of_range.len() as f64 <= beats.len() as f64 * OUT_OF_RANGE_SHARE {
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

fn label_of(lookbook: &[LookbookEntry], id: &str) -> String {
    lookbook
        .iter()
        .find(|entry| entry.id == id)
        .map_or_else(|| id.to_string(), |entry| format!("{} ({id})", entry.name))
}

fn beat_section(beat: &Beat, loaded: &Loaded, blocks: &BlockIndex) -> String {
    let characters: Vec<String> = beat
        .characters
        .iter()
        .map(|id| label_of(&loaded.lookbook, id))
        .collect();
    let location = beat
        .location
        .as_deref()
        .map_or_else(|| "none".to_string(), |id| label_of(&loaded.lookbook, id));
    format!(
        "Beat {} ({}–{}, {:.1}s)
Text: {}
Summary: {}
Characters: {}
Location: {location}
Picture prompt: {}",
        beat.no,
        beat.from,
        beat.to,
        seconds_of(beat.duration_ms()),
        beat_text(beat, &loaded.timing, blocks),
        beat.summary,
        listing(characters),
        beat.prompt
    )
}
