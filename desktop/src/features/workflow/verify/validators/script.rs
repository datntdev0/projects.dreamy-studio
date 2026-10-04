use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::models::Script;
use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::preproduction::scripting::models::ScriptUnit;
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
use crate::features::workflow::steps::script::SavedUnit;
use crate::features::workflow::steps::script::blocks_of;
use crate::features::workflow::steps::script::numbered_paragraphs;
use crate::features::workflow::steps::script::saved_unit;
use crate::features::workflow::steps::script::script_lines;
use crate::features::workflow::verify::plan::ReviewRequest;
use crate::features::workflow::verify::plan::StepChecks;
use crate::features::workflow::verify::score::code_check;
use crate::mcp::sources::Sources;
use crate::mcp::sources::project_cast;

const REVIEW_PROMPT: &str = include_str!("../../prompts/review-script.md");
const NARRATOR_CRITERIA: &str = include_str!("../../prompts/review-script-narrator.md");
const CAST_CRITERIA: &str = include_str!("../../prompts/review-script-cast.md");
const REVIEW_PURPOSE: &str = "workflow script review";
const COVERAGE_RANGE: (f64, f64) = (0.85, 1.20);
const LONG_BLOCK_WORDS: usize = 120;
const HEADING_TYPE: &str = "heading";

pub struct ScriptChecks;

impl StepChecks for ScriptChecks {
    fn code(&self, ctx: &StepContext, _output: &StepOutput) -> WorkflowCheck {
        checked(script_issues(ctx))
    }

    fn review(&self, ctx: &StepContext, _output: &StepOutput) -> Option<ReviewRequest> {
        let prompt = review_prompt(ctx).ok()?;
        Some(ReviewRequest {
            purpose: REVIEW_PURPOSE,
            prompt,
        })
    }
}

struct Loaded {
    sources: Sources,
    project: ProjectSummary,
    script: Script,
    unit: ScriptUnit,
    cast: Vec<CastMember>,
}

pub fn checked(result: Result<Vec<WorkflowIssue>, String>) -> WorkflowCheck {
    match result {
        Ok(issues) => code_check(issues),
        Err(message) => code_check(vec![WorkflowIssue::new("unreadable", message, None)]),
    }
}

fn load(ctx: &StepContext) -> Result<Loaded, String> {
    let sources = ctx.host.sources()?;
    let project = source::project_of(&sources, ctx.job.project_id)?;
    let SavedUnit { script, unit } = saved_unit(&sources, ctx.job.project_id, &ctx.job.chapter.id)?;
    let cast = project_cast(&project, &script, &sources)?;
    Ok(Loaded {
        sources,
        project,
        script,
        unit,
        cast,
    })
}

fn script_issues(ctx: &StepContext) -> Result<Vec<WorkflowIssue>, String> {
    let loaded = load(ctx)?;
    let blocks = blocks_of(&loaded.unit);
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
    issues.extend(heading_issue(blocks));
    issues.extend(coverage_issue(ctx, &loaded, blocks)?);
    issues.extend(long_block_issues(blocks));
    Ok(issues)
}

fn block_issue(issue: BlockIssue) -> WorkflowIssue {
    WorkflowIssue::new(
        "invalid_block",
        format!("Block {}: {}", issue.id, issue.error),
        Some(format!("block:{}", issue.id)),
    )
}

fn heading_issue(blocks: &[ScriptBlock]) -> Option<WorkflowIssue> {
    let first = blocks.first()?;
    (first.kind != HEADING_TYPE).then(|| {
        WorkflowIssue::new(
            "missing_heading",
            "Block đầu tiên phải là heading mang tiêu đề chương",
            Some(format!("block:{}", first.id)),
        )
    })
}

fn coverage_issue(
    ctx: &StepContext,
    loaded: &Loaded,
    blocks: &[ScriptBlock],
) -> Result<Option<WorkflowIssue>, String> {
    let chapter = source::chapter_source(&loaded.sources, &loaded.project, &ctx.job.chapter.id)?;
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
    blocks
        .iter()
        .filter(|block| is_voiced(block))
        .filter(|block| block.text.split_whitespace().count() > LONG_BLOCK_WORDS)
        .map(|block| {
            WorkflowIssue::new(
                "long_block",
                format!(
                    "Block {} dài hơn {LONG_BLOCK_WORDS} từ, hãy tách tại cuối câu",
                    block.id
                ),
                Some(format!("block:{}", block.id)),
            )
        })
        .collect()
}

fn review_prompt(ctx: &StepContext) -> Result<String, String> {
    let loaded = load(ctx)?;
    let chapter = source::chapter_source(&loaded.sources, &loaded.project, &ctx.job.chapter.id)?;
    let criteria = match ctx.job.narration {
        Narration::Narrator => NARRATOR_CRITERIA,
        Narration::Cast => CAST_CRITERIA,
    };
    Ok(REVIEW_PROMPT
        .replace("{{VOICING}}", criteria.trim_end())
        .replace("{{LANGUAGE}}", &chapter.language())
        .replace(
            "{{SCRIPT}}",
            &script_lines(blocks_of(&loaded.unit), &loaded.cast),
        )
        .replace("{{SOURCE}}", &numbered_paragraphs(&chapter)))
}
