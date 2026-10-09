use crate::features::pipeline::agent::AgentClient;
use crate::features::pipeline::agent::ClientError;
use crate::features::pipeline::agent::Extras;
use crate::features::pipeline::jobs::review::JSON_ONLY;
use crate::features::pipeline::jobs::review::RETRY_NOTE;
use crate::features::pipeline::jobs::review::ReplyIssue;
use crate::features::pipeline::jobs::review::WARN_SCORE;
use crate::features::pipeline::jobs::review::ignore_progress;
use crate::features::pipeline::jobs::review::invalid_reply;
use crate::features::pipeline::jobs::review::parse_reply;
use crate::features::pipeline::jobs::review::scored_check;
use crate::features::pipeline::jobs::review::unavailable;
use crate::features::pipeline::log::TaskLog;
use crate::features::pipeline::models::PipelineCheck;
use crate::features::pipeline::models::PipelineIssue;
use serde::Deserialize;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;

pub const SCORE_ISSUE: &str = "vision_score";
const VISION_FORMAT: &str = include_str!("vision-format.md");
const VISION_CLIS: [&str; 2] = ["claude", "codex"];
const NO_ITEMS: &str = "vision reply had no items";
const NO_VISION: &str = "no Claude or Codex agent is set for vision checks";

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

enum LookError {
    Agent(String),
    Reply(String),
}

pub struct Looker<'a> {
    pub client: Option<&'a AgentClient>,
    pub log: &'a TaskLog,
    pub cancel: &'a AtomicBool,
}

pub struct VisionAsk<'a> {
    pub purpose: &'a str,
    pub criteria: String,
    pub images: Vec<PathBuf>,
}

pub fn vision_client(clients: [&AgentClient; 2]) -> Option<&AgentClient> {
    clients.into_iter().find(|client| {
        client
            .provider()
            .is_ok_and(|id| VISION_CLIS.contains(&id.as_str()))
    })
}

pub fn inspect_images(ask: VisionAsk, looker: &Looker) -> PipelineCheck {
    let Some(client) = looker.client else {
        return unavailable(NO_VISION);
    };
    let extras = Extras {
        images: ask.images,
        ..Extras::default()
    };
    let prompt = format!("{}\n\n{VISION_FORMAT}\n{JSON_ONLY}", ask.criteria);
    match look(client, looker, ask.purpose, &prompt, &extras) {
        Ok(items) => vision_check(items),
        Err(LookError::Agent(message)) => unavailable(&message),
        Err(LookError::Reply(message)) => invalid_reply(&format!("vision reply: {message}")),
    }
}

fn look(
    client: &AgentClient,
    looker: &Looker,
    purpose: &str,
    prompt: &str,
    extras: &Extras,
) -> Result<Vec<VisionItem>, LookError> {
    let text = ask_agent(client, looker, purpose, prompt.to_string(), extras)?;
    if let Ok(reply) = parse_reply::<VisionReply>(&text) {
        return Ok(reply.items);
    }
    let retry = ask_agent(
        client,
        looker,
        purpose,
        format!("{prompt}\n\n{RETRY_NOTE}"),
        extras,
    )?;
    parse_reply::<VisionReply>(&retry)
        .map(|reply| reply.items)
        .map_err(LookError::Reply)
}

fn ask_agent(
    client: &AgentClient,
    looker: &Looker,
    purpose: &str,
    prompt: String,
    extras: &Extras,
) -> Result<String, LookError> {
    client
        .complete_with(
            purpose,
            prompt,
            looker.log,
            &ignore_progress,
            looker.cancel,
            extras,
        )
        .map_err(agent_error)
}

fn agent_error(error: ClientError) -> LookError {
    match error {
        ClientError::Cancelled => LookError::Agent("cancelled".to_string()),
        ClientError::Failed(message) => LookError::Agent(message),
    }
}

fn vision_check(items: Vec<VisionItem>) -> PipelineCheck {
    if items.is_empty() {
        return invalid_reply(NO_ITEMS);
    }
    let score = items.iter().map(|item| item.score).sum::<f64>() / items.len() as f64;
    let issues: Vec<PipelineIssue> = items.into_iter().flat_map(item_issues).collect();
    let mut check = scored_check(score, issues);
    check.pass = check.pass && !check.issues.iter().any(|issue| issue.code == SCORE_ISSUE);
    check
}

fn item_issues(item: VisionItem) -> Vec<PipelineIssue> {
    let failed = item.score < WARN_SCORE;
    let target = item.target;
    let mut issues: Vec<PipelineIssue> = item
        .issues
        .into_iter()
        .map(|issue| scoped(issue, &target, failed))
        .collect();
    if failed {
        issues.push(PipelineIssue::new(
            SCORE_ISSUE,
            format!("điểm hình ảnh {:.2}", item.score),
            Some(target),
        ));
    }
    issues
}

fn scoped(issue: ReplyIssue, target: &str, failed: bool) -> PipelineIssue {
    let mut issue = issue.into_issue();
    if failed {
        issue.target = Some(target.to_string());
    } else {
        issue.message = format!("[{target}] {}", issue.message);
        issue.target = None;
    }
    issue
}
