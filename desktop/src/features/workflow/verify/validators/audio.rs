use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::production::audiobook::files::AudiobookFiles;
use crate::features::production::audiobook::models::AudioRecord;
use crate::features::production::audiobook::rules::SegmentState;
use crate::features::production::audiobook::rules::record_of;
use crate::features::production::audiobook::rules::segment_state;
use crate::features::production::audiobook::rules::voiced_blocks;
use crate::features::workflow::models::WorkflowCheck;
use crate::features::workflow::models::WorkflowIssue;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepOutput;
use crate::features::workflow::steps::audio::voiced_seconds;
use crate::features::workflow::steps::script::saved_unit;
use crate::features::workflow::steps::voices::audiobook_files;
use crate::features::workflow::steps::voices::book_of;
use crate::features::workflow::verify::plan::StepChecks;
use crate::features::workflow::verify::validators::script::checked;
use std::fs;

const MIN_WAV_BYTES: u64 = 1024;
const MIN_SECONDS: f64 = 0.2;
const WORDS_PER_SECOND: f64 = 2.8;
const SEGMENT_SLACK_FACTOR: f64 = 3.0;
const SEGMENT_SLACK_SECONDS: f64 = 2.0;
const DURATION_RATIO: (f64, f64) = (0.5, 1.6);

pub struct AudioChecks;

impl StepChecks for AudioChecks {
    fn code(&self, ctx: &StepContext, _output: &StepOutput) -> WorkflowCheck {
        checked(audio_issues(ctx))
    }
}

fn audio_issues(ctx: &StepContext) -> Result<Vec<WorkflowIssue>, String> {
    let sources = ctx.host.sources()?;
    let saved = saved_unit(&sources, ctx.job.project_id, &ctx.job.chapter().id)?;
    let files = audiobook_files(ctx)?;
    let book = book_of(&files)?;
    let unit = &saved.unit;
    let mut issues = Vec::new();
    let mut total_words = 0;
    let mut complete = true;
    for block in voiced_blocks(unit) {
        total_words += word_count(block);
        let record = record_of(&book, &unit.id, &block.id)
            .filter(|_| segment_state(&book, &unit.id, block) == SegmentState::Done);
        match record {
            Some(record) => issues.extend(segment_issues(&files, &unit.id, block, record)?),
            None => {
                complete = false;
                issues.push(missing_issue(block));
            }
        }
    }
    if complete {
        issues.extend(duration_issue(total_words, voiced_seconds(&book, unit)));
    }
    Ok(issues)
}

fn word_count(block: &ScriptBlock) -> usize {
    block.text.split_whitespace().count()
}

fn block_target(block: &ScriptBlock) -> Option<String> {
    Some(format!("block:{}", block.id))
}

fn missing_issue(block: &ScriptBlock) -> WorkflowIssue {
    WorkflowIssue::new(
        "missing_audio",
        format!("Block {} chưa có audio hiện hành", block.id),
        block_target(block),
    )
}

fn segment_issues(
    files: &AudiobookFiles,
    unit_id: &str,
    block: &ScriptBlock,
    record: &AudioRecord,
) -> Result<Vec<WorkflowIssue>, String> {
    let path = files
        .segment_path(unit_id, &block.id)
        .map_err(|error| error.to_string())?;
    let size = fs::metadata(&path).map_or(0, |meta| meta.len());
    let mut issues = Vec::new();
    if size <= MIN_WAV_BYTES || record.dur < MIN_SECONDS {
        issues.push(WorkflowIssue::new(
            "empty_audio",
            format!("Audio của block {} trống hoặc quá ngắn", block.id),
            block_target(block),
        ));
    }
    let longest =
        word_count(block) as f64 / WORDS_PER_SECOND * SEGMENT_SLACK_FACTOR + SEGMENT_SLACK_SECONDS;
    if record.dur > longest {
        issues.push(WorkflowIssue::new(
            "segment_too_long",
            format!(
                "Audio của block {} dài {:.1}s, có thể TTS bị lỗi",
                block.id, record.dur
            ),
            block_target(block),
        ));
    }
    Ok(issues)
}

fn duration_issue(total_words: usize, seconds: f64) -> Option<WorkflowIssue> {
    if total_words == 0 {
        return None;
    }
    let expected = total_words as f64 / WORDS_PER_SECOND;
    let ratio = seconds / expected;
    let (low, high) = DURATION_RATIO;
    (!(low..=high).contains(&ratio)).then(|| {
        WorkflowIssue::new(
            "duration_mismatch",
            format!("Tổng thời lượng {seconds:.0}s lệch so với dự kiến {expected:.0}s"),
            None,
        )
    })
}
