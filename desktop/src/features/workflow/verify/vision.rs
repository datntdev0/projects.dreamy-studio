use crate::features::workflow::agent::WorkflowAgent;
use crate::features::workflow::agent::parse_reply;
use crate::features::workflow::models::CheckLayer;
use crate::features::workflow::models::WorkflowCheck;
use crate::features::workflow::models::WorkflowIssue;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepFailure;
use crate::features::workflow::verify::plan::VisionBatch;
use crate::features::workflow::verify::plan::VisionRequest;
use crate::features::workflow::verify::score::JSON_ONLY;
use crate::features::workflow::verify::score::ReplyIssue;
use crate::features::workflow::verify::score::WARN_SCORE;
use crate::features::workflow::verify::score::scored_check;
use crate::features::workflow::verify::score::unavailable;
use serde::Deserialize;

const VISION_FORMAT: &str = include_str!("../prompts/vision-format.md");

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct VisionItem {
    target: String,
    score: f64,
    issues: Vec<ReplyIssue>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct VisionReply {
    items: Vec<VisionItem>,
}

pub fn inspect(ctx: &StepContext, request: &VisionRequest) -> Option<WorkflowCheck> {
    let agent = WorkflowAgent::of(ctx);
    if !agent.can_look() {
        return None;
    }
    let mut items = Vec::new();
    for batch in &request.batches {
        match look(&agent, ctx, request.purpose, batch) {
            Ok(found) => items.extend(found),
            Err(StepFailure::Failed(message)) => {
                return Some(unavailable(CheckLayer::Vision, &message));
            }
            Err(StepFailure::Cancelled) => {
                return Some(unavailable(CheckLayer::Vision, "cancelled"));
            }
        }
    }
    Some(vision_check(items))
}

fn look(
    agent: &WorkflowAgent,
    ctx: &StepContext,
    purpose: &str,
    batch: &VisionBatch,
) -> Result<Vec<VisionItem>, StepFailure> {
    let prompt = format!("{}\n\n{VISION_FORMAT}\n{JSON_ONLY}", batch.prompt);
    let text = agent.look(ctx, purpose, prompt, &batch.images)?;
    Ok(parse_reply::<VisionReply>(&text)
        .map(|reply| reply.items)
        .unwrap_or_default())
}

fn vision_check(items: Vec<VisionItem>) -> WorkflowCheck {
    if items.is_empty() {
        return unavailable(CheckLayer::Vision, "vision reply had no items");
    }
    let score = items.iter().map(|item| item.score).sum::<f64>() / items.len() as f64;
    let mut issues: Vec<WorkflowIssue> = Vec::new();
    for item in items {
        let failed = item.score < WARN_SCORE;
        let target = item.target.clone();
        let scope = failed.then_some(target.as_str());
        issues.extend(
            item.issues
                .into_iter()
                .map(|issue| scoped(issue, &target, scope)),
        );
        if failed {
            issues.push(WorkflowIssue::new(
                "vision_score",
                format!("điểm hình ảnh {:.2}", item.score),
                Some(target),
            ));
        }
    }
    let mut check = scored_check(CheckLayer::Vision, score, issues);
    check.pass = check.pass
        && !check
            .issues
            .iter()
            .any(|issue| issue.code == "vision_score");
    check
}

fn scoped(issue: ReplyIssue, target: &str, scope: Option<&str>) -> WorkflowIssue {
    let mut issue = issue.into_issue();
    match scope {
        Some(scope) => issue.target = Some(scope.to_string()),
        None => {
            issue.message = format!("[{target}] {}", issue.message);
            issue.target = None;
        }
    }
    issue
}
