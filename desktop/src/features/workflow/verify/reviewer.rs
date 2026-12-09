use crate::features::workflow::agent::WorkflowAgent;
use crate::features::workflow::agent::parse_reply;
use crate::features::workflow::models::CheckLayer;
use crate::features::workflow::models::WorkflowCheck;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepFailure;
use crate::features::workflow::verify::plan::ReviewRequest;
use crate::features::workflow::verify::score::JSON_ONLY;
use crate::features::workflow::verify::score::ReplyIssue;
use crate::features::workflow::verify::score::scored_check;
use crate::features::workflow::verify::score::unavailable;
use serde::Deserialize;

const REVIEW_FORMAT: &str = include_str!("../prompts/review-format.md");
const RETRY_NOTE: &str = "Your previous reply could not be parsed.";

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct ReviewReply {
    pass: bool,
    score: f64,
    issues: Vec<ReplyIssue>,
}

pub fn review(ctx: &StepContext, request: &ReviewRequest) -> WorkflowCheck {
    let agent = WorkflowAgent::of(ctx);
    let prompt = format!("{}\n\n{REVIEW_FORMAT}\n{JSON_ONLY}", request.prompt);
    match ask(&agent, ctx, request.purpose, prompt.clone()) {
        Ok(Some(reply)) => reply_check(reply),
        Ok(None) => retry(&agent, ctx, request.purpose, prompt),
        Err(StepFailure::Failed(message)) => unavailable(CheckLayer::Llm, &message),
        Err(StepFailure::Cancelled) => unavailable(CheckLayer::Llm, "cancelled"),
    }
}

fn retry(agent: &WorkflowAgent, ctx: &StepContext, purpose: &str, prompt: String) -> WorkflowCheck {
    match ask(
        agent,
        ctx,
        purpose,
        format!("{prompt}\n\n{RETRY_NOTE} {JSON_ONLY}"),
    ) {
        Ok(Some(reply)) => reply_check(reply),
        Ok(None) => WorkflowCheck {
            layer: CheckLayer::Llm,
            pass: false,
            score: None,
            issues: vec![
                ReplyIssue {
                    code: "invalid_reply".to_string(),
                    message: "reviewer did not return valid JSON".to_string(),
                    target: None,
                }
                .into_issue(),
            ],
        },
        Err(StepFailure::Failed(message)) => unavailable(CheckLayer::Llm, &message),
        Err(StepFailure::Cancelled) => unavailable(CheckLayer::Llm, "cancelled"),
    }
}

fn ask(
    agent: &WorkflowAgent,
    ctx: &StepContext,
    purpose: &str,
    prompt: String,
) -> Result<Option<ReviewReply>, StepFailure> {
    let text = agent.review(ctx, purpose, prompt)?;
    Ok(parse_reply(&text).ok())
}

fn reply_check(reply: ReviewReply) -> WorkflowCheck {
    let score = if reply.pass {
        reply.score
    } else {
        reply.score.min(0.59)
    };
    scored_check(
        CheckLayer::Llm,
        score,
        reply
            .issues
            .into_iter()
            .map(ReplyIssue::into_issue)
            .collect(),
    )
}
