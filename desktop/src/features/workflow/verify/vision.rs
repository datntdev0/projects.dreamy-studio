use crate::features::workflow::agent::NO_VISION;
use crate::features::workflow::agent::RETRY_NOTE;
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
use crate::features::workflow::verify::score::invalid_reply;
use crate::features::workflow::verify::score::scored_check;
use crate::features::workflow::verify::score::unavailable;
use serde::Deserialize;

const VISION_FORMAT: &str = include_str!("../prompts/vision-format.md");
const NO_ITEMS: &str = "vision reply had no items";

enum LookError {
    Agent(StepFailure),
    Reply(String),
}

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
        return Some(unavailable(CheckLayer::Vision, NO_VISION));
    }
    let mut items = Vec::new();
    for batch in &request.batches {
        match look(&agent, ctx, request.purpose, batch) {
            Ok(found) => items.extend(found),
            Err(LookError::Agent(failure)) => {
                return Some(unavailable(CheckLayer::Vision, failure.message()));
            }
            Err(LookError::Reply(message)) => {
                return Some(invalid_reply(
                    CheckLayer::Vision,
                    &format!("vision reply: {message}"),
                ));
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
) -> Result<Vec<VisionItem>, LookError> {
    let prompt = format!("{}\n\n{VISION_FORMAT}\n{JSON_ONLY}", batch.prompt);
    let text = agent
        .look(ctx, purpose, prompt.clone(), &batch.images)
        .map_err(LookError::Agent)?;
    if let Ok(reply) = parse_reply::<VisionReply>(&text) {
        return Ok(reply.items);
    }
    let retry = agent
        .look(
            ctx,
            purpose,
            format!("{prompt}\n\n{RETRY_NOTE}"),
            &batch.images,
        )
        .map_err(LookError::Agent)?;
    parse_reply::<VisionReply>(&retry)
        .map(|reply| reply.items)
        .map_err(LookError::Reply)
}

fn vision_check(items: Vec<VisionItem>) -> WorkflowCheck {
    if items.is_empty() {
        return invalid_reply(CheckLayer::Vision, NO_ITEMS);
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
