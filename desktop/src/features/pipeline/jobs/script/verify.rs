use crate::features::pipeline::jobs::review::Reviewer;
use crate::features::pipeline::jobs::review::code_check;
use crate::features::pipeline::jobs::review::review;
use crate::features::pipeline::jobs::script::draft::BLOCK_TARGET_PREFIX;
use crate::features::pipeline::jobs::script::draft::HEADING_TYPE;
use crate::features::pipeline::jobs::script::draft::NARRATION_TYPE;
use crate::features::pipeline::jobs::script::draft::ScriptSettings;
use crate::features::pipeline::jobs::script::draft::Voicing;
use crate::features::pipeline::jobs::script::draft::block_target;
use crate::features::pipeline::jobs::script::draft::script_lines;
use crate::features::pipeline::jobs::script::source::ChapterSource;
use crate::features::pipeline::jobs::script::source::count_words;
use crate::features::pipeline::models::PipelineCheck;
use crate::features::pipeline::models::PipelineIssue;
use crate::features::preproduction::scripting::commit::ChapterDraft;
use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::preproduction::scripting::review::BlockIssue;
use crate::features::preproduction::scripting::review::ReviewBasis;
use crate::features::preproduction::scripting::review::spoken_words;
use crate::features::preproduction::scripting::review::validate_blocks;
use crate::features::production::audiobook::rules::is_voiced;
use std::collections::HashMap;

const REVIEW_PROMPT: &str = include_str!("review.md");
const NARRATOR_CRITERIA: &str = include_str!("review-narrator.md");
const CAST_CRITERIA: &str = include_str!("review-cast.md");
const REVIEW_PURPOSE: &str = "chapter script review";
const COVERAGE_RANGE: (f64, f64) = (0.85, 1.20);
const BLOCK_WORDS: (usize, usize) = (15, 80);
const BLOCK_LENGTH: &str = "block_length";
const HEADING_NOTE: &str = "the first `heading` block reads the chapter title (it comes from the chapter metadata, not the paragraphs)";
const NO_HEADING_NOTE: &str = "there is no `heading` block and the chapter title is not read";
const PAUSE_NOTE: &str = "`pause` blocks between scenes";
const NO_PAUSE_NOTE: &str = "there are no `pause` blocks between scenes";

pub struct Verification<'a> {
    pub draft: &'a ChapterDraft,
    pub chapter: &'a ChapterSource,
    pub settings: ScriptSettings,
    pub types: &'a [String],
}

pub fn verify(target: &Verification, reviewer: &Reviewer) -> Vec<PipelineCheck> {
    let mut checks = vec![code_check(code_issues(target))];
    if checks[0].pass {
        checks.push(review(reviewer, REVIEW_PURPOSE, &review_prompt(target)));
    }
    label_issues(&target.draft.blocks, &mut checks);
    checks
}

fn code_issues(target: &Verification) -> Vec<PipelineIssue> {
    let blocks = target.draft.blocks.as_slice();
    if blocks.is_empty() {
        return vec![PipelineIssue::new(
            "empty_script",
            "Kịch bản chưa có block nào",
            None,
        )];
    }
    let cast = target.draft.speakers();
    let basis = ReviewBasis {
        types: target.types,
        cast: &cast,
        current: blocks,
    };
    let mut issues: Vec<PipelineIssue> = validate_blocks(&basis, blocks)
        .into_iter()
        .map(block_issue)
        .collect();
    if target.settings.heading {
        issues.extend(heading_issue(blocks));
    }
    issues.extend(coverage_issue(target.chapter, blocks));
    issues.extend(long_block_issues(blocks));
    if target.settings.pause {
        issues.extend(short_block_issues(blocks));
    }
    issues
}

fn block_issue(issue: BlockIssue) -> PipelineIssue {
    PipelineIssue::new("invalid_block", issue.error, block_target(&issue.id))
}

fn heading_issue(blocks: &[ScriptBlock]) -> Option<PipelineIssue> {
    let first = blocks.first()?;
    (first.kind != HEADING_TYPE).then(|| {
        PipelineIssue::new(
            "missing_heading",
            "Block đầu tiên phải là heading mang tiêu đề chương",
            block_target(&first.id),
        )
    })
}

fn coverage_issue(chapter: &ChapterSource, blocks: &[ScriptBlock]) -> Option<PipelineIssue> {
    let source_words = chapter.words() as f64;
    if source_words == 0.0 {
        return None;
    }
    let ratio = spoken_words(blocks) as f64 / source_words;
    let (low, high) = COVERAGE_RANGE;
    if (low..=high).contains(&ratio) {
        return None;
    }
    Some(PipelineIssue::new(
        "coverage",
        format!(
            "Số từ kịch bản bằng {:.0}% bản gốc, cần từ {:.0}% đến {:.0}%",
            ratio * 100.0,
            low * 100.0,
            high * 100.0
        ),
        None,
    ))
}

fn long_block_issues(blocks: &[ScriptBlock]) -> Vec<PipelineIssue> {
    let max = BLOCK_WORDS.1;
    blocks
        .iter()
        .filter(|block| is_voiced(block) && count_words(&block.text) > max)
        .map(|block| {
            length_issue(
                block,
                format!("Block dài hơn {max} từ, hãy tách tại cuối câu"),
            )
        })
        .collect()
}

fn short_block_issues(blocks: &[ScriptBlock]) -> Vec<PipelineIssue> {
    let min = BLOCK_WORDS.0;
    blocks
        .iter()
        .enumerate()
        .filter(|(index, _)| is_mergeable(blocks, *index))
        .map(|(_, block)| {
            length_issue(
                block,
                format!("Block ngắn hơn {min} từ, hãy gộp với block narration liền kề"),
            )
        })
        .collect()
}

fn is_mergeable(blocks: &[ScriptBlock], index: usize) -> bool {
    let block = &blocks[index];
    let words = count_words(&block.text);
    if block.kind != NARRATION_TYPE || words >= BLOCK_WORDS.0 {
        return false;
    }
    let previous = index.checked_sub(1).and_then(|before| blocks.get(before));
    [previous, blocks.get(index + 1)]
        .into_iter()
        .flatten()
        .any(|other| {
            other.kind == NARRATION_TYPE && words + count_words(&other.text) <= BLOCK_WORDS.1
        })
}

fn length_issue(block: &ScriptBlock, message: String) -> PipelineIssue {
    PipelineIssue::new(BLOCK_LENGTH, message, block_target(&block.id))
}

fn review_prompt(target: &Verification) -> String {
    let criteria = match target.settings.voicing {
        Voicing::Narrator => NARRATOR_CRITERIA,
        Voicing::Cast => CAST_CRITERIA,
    };
    REVIEW_PROMPT
        .replace("{{VOICING}}", criteria.trim_end())
        .replace("{{HEADING_NOTE}}", heading_note(target.settings.heading))
        .replace("{{PAUSE_NOTE}}", pause_note(target.settings.pause))
        .replace("{{LANGUAGE}}", &target.chapter.language())
        .replace(
            "{{SCRIPT}}",
            &script_lines(&target.draft.blocks, &target.draft.speakers()),
        )
        .replace("{{SOURCE}}", &target.chapter.numbered())
}

fn heading_note(heading: bool) -> &'static str {
    if heading {
        HEADING_NOTE
    } else {
        NO_HEADING_NOTE
    }
}

fn pause_note(pause: bool) -> &'static str {
    if pause { PAUSE_NOTE } else { NO_PAUSE_NOTE }
}

fn label_issues(blocks: &[ScriptBlock], checks: &mut [PipelineCheck]) {
    let positions: HashMap<&str, usize> = blocks
        .iter()
        .enumerate()
        .map(|(index, block)| (block.id.as_str(), index + 1))
        .collect();
    checks
        .iter_mut()
        .flat_map(|check| check.issues.iter_mut())
        .for_each(|issue| issue.label = block_label(issue, &positions));
}

fn block_label(issue: &PipelineIssue, positions: &HashMap<&str, usize>) -> Option<String> {
    let id = issue.target.as_deref()?.strip_prefix(BLOCK_TARGET_PREFIX)?;
    positions.get(id).map(|position| format!("#{position}"))
}
