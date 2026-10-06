use crate::features::preproduction::scripting::apply::stored_script;
use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::models::Script;
use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::preproduction::scripting::review::BlockIssue;
use crate::features::preproduction::scripting::review::ReviewBasis;
use crate::features::preproduction::scripting::review::spoken_words;
use crate::features::preproduction::scripting::review::validate_blocks;
use crate::features::production::audiobook::rules::is_voiced;
use crate::features::project::models::ProjectSummary;
use crate::features::workflow::models::Narration;
use crate::features::workflow::models::WorkflowCheck;
use crate::features::workflow::models::WorkflowIssue;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepOutput;
use crate::features::workflow::source;
use crate::features::workflow::source::count_words;
use crate::features::workflow::steps::reference_of;
use crate::features::workflow::steps::script::BLOCK_TARGET_PREFIX;
use crate::features::workflow::steps::script::HEADING_TYPE;
use crate::features::workflow::steps::script::NARRATION_TYPE;
use crate::features::workflow::steps::script::ScriptReference;
use crate::features::workflow::steps::script::numbered_paragraphs;
use crate::features::workflow::steps::script::script_lines;
use crate::features::workflow::verify::plan::ReviewRequest;
use crate::features::workflow::verify::plan::StepChecks;
use crate::features::workflow::verify::score::code_check;
use crate::mcp::sources::Sources;
use std::collections::HashMap;

const REVIEW_PROMPT: &str = include_str!("../../prompts/review-script.md");
const NARRATOR_CRITERIA: &str = include_str!("../../prompts/review-script-narrator.md");
const CAST_CRITERIA: &str = include_str!("../../prompts/review-script-cast.md");
const NO_DRAFT: &str = "the script output holds no draft";
const REVIEW_PURPOSE: &str = "workflow script review";
const COVERAGE_RANGE: (f64, f64) = (0.85, 1.20);
const BLOCK_WORDS: (usize, usize) = (15, 80);
const BLOCK_LENGTH: &str = "block_length";
const HEADING_NOTE: &str = "the first `heading` block reads the chapter title (it comes from the chapter metadata, not the paragraphs)";
const NO_HEADING_NOTE: &str = "there is no `heading` block and the chapter title is not read";
const PAUSE_NOTE: &str = "`pause` blocks between scenes";
const NO_PAUSE_NOTE: &str = "there are no `pause` blocks between scenes";

pub struct ScriptChecks;

impl StepChecks for ScriptChecks {
    fn code(&self, ctx: &StepContext, output: &StepOutput) -> WorkflowCheck {
        checked(script_issues(ctx, output))
    }

    fn review(&self, ctx: &StepContext, output: &StepOutput) -> Option<ReviewRequest> {
        let prompt = review_prompt(ctx, output).ok()?;
        Some(ReviewRequest {
            purpose: REVIEW_PURPOSE,
            prompt,
        })
    }

    fn label(&self, ctx: &StepContext, output: &StepOutput, results: &mut [WorkflowCheck]) {
        let Ok(loaded) = load(ctx, output) else {
            return;
        };
        let positions = block_positions(&loaded.blocks);
        results
            .iter_mut()
            .flat_map(|check| check.issues.iter_mut())
            .for_each(|issue| issue.label = block_label(issue, &positions));
    }
}

fn block_positions(blocks: &[ScriptBlock]) -> HashMap<&str, usize> {
    blocks
        .iter()
        .enumerate()
        .map(|(index, block)| (block.id.as_str(), index + 1))
        .collect()
}

fn block_label(issue: &WorkflowIssue, positions: &HashMap<&str, usize>) -> Option<String> {
    let id = issue.target.as_deref()?.strip_prefix(BLOCK_TARGET_PREFIX)?;
    positions.get(id).map(|position| format!("#{position}"))
}

struct Loaded {
    sources: Sources,
    project: ProjectSummary,
    script: Script,
    blocks: Vec<ScriptBlock>,
    cast: Vec<CastMember>,
}

pub fn checked(result: Result<Vec<WorkflowIssue>, String>) -> WorkflowCheck {
    match result {
        Ok(issues) => code_check(issues),
        Err(message) => code_check(vec![WorkflowIssue::new("unreadable", message, None)]),
    }
}

fn load(ctx: &StepContext, output: &StepOutput) -> Result<Loaded, String> {
    let sources = ctx.host.sources()?;
    let project = source::project_of(&sources, ctx.job.project_id)?;
    let script = stored_script(sources.details.as_ref(), ctx.job.project_id)?;
    let reference: ScriptReference = reference_of(output)?;
    let draft = reference.draft.ok_or(NO_DRAFT)?;
    let cast = draft.speakers();
    Ok(Loaded {
        sources,
        project,
        script,
        blocks: draft.blocks,
        cast,
    })
}

fn script_issues(ctx: &StepContext, output: &StepOutput) -> Result<Vec<WorkflowIssue>, String> {
    let loaded = load(ctx, output)?;
    let blocks = loaded.blocks.as_slice();
    if blocks.is_empty() {
        return Ok(vec![WorkflowIssue::new(
            "empty_script",
            "Kịch bản chưa có block nào",
            None,
        )]);
    }
    let basis = ReviewBasis {
        types: &loaded.script.cfg.types,
        cast: &loaded.cast,
        current: blocks,
    };
    let mut issues: Vec<WorkflowIssue> = validate_blocks(&basis, blocks)
        .into_iter()
        .map(block_issue)
        .collect();
    if ctx.job.heading {
        issues.extend(heading_issue(blocks));
    }
    issues.extend(coverage_issue(ctx, &loaded, blocks)?);
    issues.extend(long_block_issues(blocks));
    if ctx.job.pause {
        issues.extend(short_block_issues(blocks));
    }
    Ok(issues)
}

fn block_issue(issue: BlockIssue) -> WorkflowIssue {
    WorkflowIssue::new(
        "invalid_block",
        issue.error,
        Some(format!("{BLOCK_TARGET_PREFIX}{}", issue.id)),
    )
}

fn heading_issue(blocks: &[ScriptBlock]) -> Option<WorkflowIssue> {
    let first = blocks.first()?;
    (first.kind != HEADING_TYPE).then(|| {
        WorkflowIssue::new(
            "missing_heading",
            "Block đầu tiên phải là heading mang tiêu đề chương",
            Some(format!("{BLOCK_TARGET_PREFIX}{}", first.id)),
        )
    })
}

fn coverage_issue(
    ctx: &StepContext,
    loaded: &Loaded,
    blocks: &[ScriptBlock],
) -> Result<Option<WorkflowIssue>, String> {
    let chapter = source::chapter_source(&loaded.sources, &loaded.project, &ctx.job.chapter().id)?;
    let source_words = chapter.words() as f64;
    if source_words == 0.0 {
        return Ok(None);
    }
    let ratio = spoken_words(blocks) as f64 / source_words;
    let (low, high) = COVERAGE_RANGE;
    if (low..=high).contains(&ratio) {
        return Ok(None);
    }
    Ok(Some(WorkflowIssue::new(
        "coverage",
        format!(
            "Số từ kịch bản bằng {:.0}% bản gốc, cần từ {:.0}% đến {:.0}%",
            ratio * 100.0,
            low * 100.0,
            high * 100.0
        ),
        None,
    )))
}

fn long_block_issues(blocks: &[ScriptBlock]) -> Vec<WorkflowIssue> {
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

fn short_block_issues(blocks: &[ScriptBlock]) -> Vec<WorkflowIssue> {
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

fn length_issue(block: &ScriptBlock, message: String) -> WorkflowIssue {
    WorkflowIssue::new(
        BLOCK_LENGTH,
        message,
        Some(format!("{BLOCK_TARGET_PREFIX}{}", block.id)),
    )
}

fn review_prompt(ctx: &StepContext, output: &StepOutput) -> Result<String, String> {
    let loaded = load(ctx, output)?;
    let chapter = source::chapter_source(&loaded.sources, &loaded.project, &ctx.job.chapter().id)?;
    let criteria = match ctx.job.narration {
        Narration::Narrator => NARRATOR_CRITERIA,
        Narration::Cast => CAST_CRITERIA,
    };
    Ok(REVIEW_PROMPT
        .replace("{{VOICING}}", criteria.trim_end())
        .replace("{{HEADING_NOTE}}", heading_note(ctx.job.heading))
        .replace("{{PAUSE_NOTE}}", pause_note(ctx.job.pause))
        .replace("{{LANGUAGE}}", &chapter.language())
        .replace("{{SCRIPT}}", &script_lines(&loaded.blocks, &loaded.cast))
        .replace("{{SOURCE}}", &numbered_paragraphs(&chapter)))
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
