use crate::features::pipeline::agent::AgentClient;
use crate::features::pipeline::agent::ClientError;
use crate::features::pipeline::agent::Extras;
use crate::features::pipeline::jobs::lookbook::batch::variant_text;
use crate::features::pipeline::jobs::lookbook::variant_target;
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
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use serde::Deserialize;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;

pub const SCORE_ISSUE: &str = "vision_score";
const VISION_PROMPT: &str = include_str!("vision.md");
const VISION_FORMAT: &str = include_str!("vision-format.md");
const PURPOSE: &str = "lookbook vision";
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

pub struct Drawn {
    pub variant: LookbookVariant,
    pub path: PathBuf,
}

pub struct VisionTarget<'a> {
    pub entry: &'a LookbookEntry,
    pub drawn: &'a [Drawn],
    pub style: &'a str,
}

pub struct Looker<'a> {
    pub client: Option<&'a AgentClient>,
    pub log: &'a TaskLog,
    pub cancel: &'a AtomicBool,
}

pub fn inspect(target: &VisionTarget, looker: &Looker) -> PipelineCheck {
    let Some(client) = looker.client else {
        return unavailable(NO_VISION);
    };
    let extras = Extras {
        images: target
            .drawn
            .iter()
            .map(|image| image.path.clone())
            .collect(),
        ..Extras::default()
    };
    let prompt = format!("{}\n\n{VISION_FORMAT}\n{JSON_ONLY}", vision_prompt(target));
    match look(client, looker, &prompt, &extras) {
        Ok(items) => vision_check(items),
        Err(LookError::Agent(message)) => unavailable(&message),
        Err(LookError::Reply(message)) => invalid_reply(&format!("vision reply: {message}")),
    }
}

fn look(
    client: &AgentClient,
    looker: &Looker,
    prompt: &str,
    extras: &Extras,
) -> Result<Vec<VisionItem>, LookError> {
    let text = ask(client, looker, prompt.to_string(), extras)?;
    if let Ok(reply) = parse_reply::<VisionReply>(&text) {
        return Ok(reply.items);
    }
    let retry = ask(client, looker, format!("{prompt}\n\n{RETRY_NOTE}"), extras)?;
    parse_reply::<VisionReply>(&retry)
        .map(|reply| reply.items)
        .map_err(LookError::Reply)
}

fn ask(
    client: &AgentClient,
    looker: &Looker,
    prompt: String,
    extras: &Extras,
) -> Result<String, LookError> {
    client
        .complete_with(
            PURPOSE,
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

fn vision_prompt(target: &VisionTarget) -> String {
    let lines: Vec<String> = target
        .drawn
        .iter()
        .enumerate()
        .map(|(index, image)| image_line(target.entry, index + 1, &image.variant))
        .collect();
    VISION_PROMPT
        .replace("{{STYLE}}", target.style)
        .replace("{{IMAGES}}", &lines.join("\n"))
}

fn image_line(entry: &LookbookEntry, number: usize, variant: &LookbookVariant) -> String {
    format!(
        "Image {number} → target {}: {} — {} [{}]",
        variant_target(&entry.id, &variant.id),
        entry.name,
        entry.description,
        image_role(entry.kind, variant)
    )
}

fn image_role(kind: LookbookKind, variant: &LookbookVariant) -> String {
    match (kind, variant.base) {
        (LookbookKind::Character, true) => "character base sheet".to_string(),
        (LookbookKind::Character, false) => format!("outfit variant: {}", variant_text(variant)),
        (LookbookKind::Location, true) => "location base lineart sheet".to_string(),
        (LookbookKind::Location, false) => {
            format!("location look variant: {}", variant_text(variant))
        }
        (LookbookKind::Artifact, true) => "artifact sheet".to_string(),
        (LookbookKind::Artifact, false) => format!("artifact variant: {}", variant_text(variant)),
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
