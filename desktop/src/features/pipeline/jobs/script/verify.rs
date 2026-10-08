use crate::features::pipeline::agent::AgentClient;
use crate::features::pipeline::agent::ClientError;
use crate::features::pipeline::jobs::script::draft::BLOCK_TARGET_PREFIX;
use crate::features::pipeline::jobs::script::draft::HEADING_TYPE;
use crate::features::pipeline::jobs::script::draft::NARRATION_TYPE;
use crate::features::pipeline::jobs::script::draft::ScriptSettings;
use crate::features::pipeline::jobs::script::draft::Voicing;
use crate::features::pipeline::jobs::script::draft::block_target;
use crate::features::pipeline::jobs::script::draft::script_lines;
use crate::features::pipeline::jobs::script::source::ChapterSource;
use crate::features::pipeline::jobs::script::source::count_words;
use crate::features::pipeline::log::TaskLog;
use crate::features::pipeline::models::CheckLayer;
use crate::features::pipeline::models::PipelineCheck;
use crate::features::pipeline::models::PipelineIssue;
use crate::features::preproduction::scripting::commit::ChapterDraft;
use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::preproduction::scripting::review::BlockIssue;
use crate::features::preproduction::scripting::review::ReviewBasis;
use crate::features::preproduction::scripting::review::spoken_words;
use crate::features::preproduction::scripting::review::validate_blocks;
use crate::features::production::audiobook::rules::is_voiced;
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::atomic::AtomicBool;

const REVIEW_PROMPT: &str = include_str!("review.md");
const NARRATOR_CRITERIA: &str = include_str!("review-narrator.md");
const CAST_CRITERIA: &str = include_str!("review-cast.md");
const REVIEW_FORMAT: &str = include_str!("review-format.md");
const REVIEW_PURPOSE: &str = "chapter script review";
const JSON_ONLY: &str = "Reply with ONLY one JSON object, no prose, no code fence.";
const PARSE_RETRY: &str = "Your previous reply could not be parsed.";
const COVERAGE_RANGE: (f64, f64) = (0.85, 1.20);
const BLOCK_WORDS: (usize, usize) = (15, 80);
const BLOCK_LENGTH: &str = "block_length";
const AUTO_PASS_SCORE: f64 = 0.8;
const WARN_SCORE: f64 = 0.6;
const FAIL_CAP: f64 = 0.59;
const LOW_SCORE: &str = "low_score";
const UNAVAILABLE: &str = "checker_unavailable";
const INVALID_REPLY: &str = "invalid_reply";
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

pub struct Reviewer<'a> {
    pub client: &'a AgentClient,
    pub log: &'a TaskLog,
    pub cancel: &'a AtomicBool,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct ReviewReply {
    pass: bool,
    score: f64,
    issues: Vec<ReplyIssue>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct ReplyIssue {
    code: String,
    message: String,
    target: Option<String>,
}

impl ReplyIssue {
    fn into_issue(self) -> PipelineIssue {
        let code = if self.code.is_empty() {
            "review".to_string()
        } else {
            self.code
        };
        PipelineIssue::new(
            &code,
            self.message,
            self.target.filter(|target| !target.trim().is_empty()),
        )
    }
}

pub fn verify(target: &Verification, reviewer: &Reviewer) -> Vec<PipelineCheck> {
    let mut checks = vec![code_check(code_issues(target))];
    if checks[0].pass {
        checks.push(review(target, reviewer));
    }
    label_issues(&target.draft.blocks, &mut checks);
    checks
}

pub fn passed(checks: &[PipelineCheck]) -> bool {
    checks.iter().all(|check| check.pass)
}

pub fn failed_issues(checks: &[PipelineCheck]) -> Vec<PipelineIssue> {
    checks
        .iter()
        .filter(|check| !check.pass)
        .flat_map(|check| check.issues.iter().cloned())
        .collect()
}

pub fn is_app_note(code: &str) -> bool {
    code == LOW_SCORE || code == UNAVAILABLE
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

fn review(target: &Verification, reviewer: &Reviewer) -> PipelineCheck {
    let prompt = format!("{}\n\n{REVIEW_FORMAT}\n{JSON_ONLY}", review_prompt(target));
    match ask(reviewer, prompt.clone()) {
        Ok(Some(reply)) => reply_check(reply),
        Ok(None) => retry_review(reviewer, prompt),
        Err(message) => unavailable(&message),
    }
}

fn retry_review(reviewer: &Reviewer, prompt: String) -> PipelineCheck {
    match ask(reviewer, format!("{prompt}\n\n{PARSE_RETRY} {JSON_ONLY}")) {
        Ok(Some(reply)) => reply_check(reply),
        Ok(None) => invalid_reply("reviewer did not return valid JSON"),
        Err(message) => unavailable(&message),
    }
}

fn ask(reviewer: &Reviewer, prompt: String) -> Result<Option<ReviewReply>, String> {
    let text = reviewer
        .client
        .complete(
            REVIEW_PURPOSE,
            prompt,
            reviewer.log,
            &ignore_progress,
            reviewer.cancel,
        )
        .map_err(client_message)?;
    Ok(super::parse_reply(&text).ok())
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

fn reply_check(reply: ReviewReply) -> PipelineCheck {
    let score = if reply.pass {
        reply.score
    } else {
        reply.score.min(FAIL_CAP)
    };
    let issues = reply
        .issues
        .into_iter()
        .map(ReplyIssue::into_issue)
        .collect();
    scored_check(score, issues)
}

fn scored_check(score: f64, mut issues: Vec<PipelineIssue>) -> PipelineCheck {
    let score = score.clamp(0.0, 1.0);
    let pass = score >= WARN_SCORE;
    if pass && score < AUTO_PASS_SCORE {
        issues.push(PipelineIssue::new(
            LOW_SCORE,
            format!("điểm {score:.2} thấp hơn ngưỡng tự duyệt"),
            None,
        ));
    }
    PipelineCheck {
        layer: CheckLayer::Llm,
        pass,
        score: Some(score),
        issues,
    }
}

fn unavailable(reason: &str) -> PipelineCheck {
    PipelineCheck {
        layer: CheckLayer::Llm,
        pass: true,
        score: None,
        issues: vec![PipelineIssue::new(UNAVAILABLE, reason, None)],
    }
}

fn invalid_reply(reason: &str) -> PipelineCheck {
    PipelineCheck {
        layer: CheckLayer::Llm,
        pass: false,
        score: None,
        issues: vec![PipelineIssue::new(INVALID_REPLY, reason, None)],
    }
}

fn code_check(issues: Vec<PipelineIssue>) -> PipelineCheck {
    PipelineCheck {
        layer: CheckLayer::Code,
        pass: issues.is_empty(),
        score: None,
        issues,
    }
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

fn client_message(error: ClientError) -> String {
    match error {
        ClientError::Cancelled => "cancelled".to_string(),
        ClientError::Failed(message) => message,
    }
}

fn ignore_progress(_: u8) {}
