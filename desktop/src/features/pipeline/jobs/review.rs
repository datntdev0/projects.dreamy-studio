use crate::features::pipeline::agent::AgentClient;
use crate::features::pipeline::agent::ClientError;
use crate::features::pipeline::job::TaskOutcome;
use crate::features::pipeline::log::TaskLog;
use crate::features::pipeline::models::CheckLayer;
use crate::features::pipeline::models::LogLevel;
use crate::features::pipeline::models::PipelineCheck;
use crate::features::pipeline::models::PipelineError;
use crate::features::pipeline::models::PipelineIssue;
use crate::features::pipeline::models::PipelineResult;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use std::collections::HashMap;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::Ordering;

const REVIEW_FORMAT: &str = include_str!("review-format.md");
pub const JSON_ONLY: &str = "Reply with ONLY one JSON object, no prose, no code fence.";
const PARSE_RETRY: &str = "Your previous reply could not be parsed.";
const AUTO_PASS_SCORE: f64 = 0.8;
pub const WARN_SCORE: f64 = 0.6;
const FAIL_CAP: f64 = 0.59;
const LOW_SCORE: &str = "low_score";
const UNAVAILABLE: &str = "checker_unavailable";
const INVALID_REPLY: &str = "invalid_reply";
const FENCE: &str = "```";
const NO_JSON: &str = "the reply has no JSON";
pub const RETRY_NOTE: &str =
    "Your previous reply was not valid JSON. Reply with ONLY the JSON object.";
const VERIFY_PROGRESS: u8 = 60;
const ATTEMPT_PROGRESS: u8 = 8;
pub const SAVE_PROGRESS: u8 = 95;

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct Revision {
    pub session: String,
    pub feedback: Vec<PipelineIssue>,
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
pub struct ReplyIssue {
    code: String,
    message: String,
    target: Option<String>,
}

impl ReplyIssue {
    pub fn into_issue(self) -> PipelineIssue {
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

pub fn review(reviewer: &Reviewer, purpose: &str, criteria: &str) -> PipelineCheck {
    let prompt = format!("{criteria}\n\n{REVIEW_FORMAT}\n{JSON_ONLY}");
    match ask(reviewer, purpose, prompt.clone()) {
        Ok(Some(reply)) => reply_check(reply),
        Ok(None) => retry_review(reviewer, purpose, prompt),
        Err(message) => unavailable(&message),
    }
}

pub fn code_check(issues: Vec<PipelineIssue>) -> PipelineCheck {
    PipelineCheck {
        layer: CheckLayer::Code,
        pass: issues.is_empty(),
        score: None,
        issues,
    }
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

pub fn merged_checks(groups: &[Vec<PipelineCheck>]) -> Vec<PipelineCheck> {
    let mut merged: Vec<PipelineCheck> = Vec::new();
    for check in groups.iter().flatten() {
        match merged.iter_mut().find(|item| item.layer == check.layer) {
            Some(item) => merge_check(item, check),
            None => merged.push(check.clone()),
        }
    }
    merged
}

fn merge_check(into: &mut PipelineCheck, check: &PipelineCheck) {
    into.pass = into.pass && check.pass;
    into.score = match (into.score, check.score) {
        (Some(left), Some(right)) => Some(left.min(right)),
        (left, right) => left.or(right),
    };
    into.issues.extend(check.issues.iter().cloned());
}

pub fn is_app_note(code: &str) -> bool {
    code == LOW_SCORE || code == UNAVAILABLE
}

pub fn log_checks(log: &TaskLog, checks: &[PipelineCheck]) {
    for check in checks {
        log.level(check_level(check), &check_line(check));
        for issue in &check.issues {
            log.level(issue_level(check, issue), &issue_line(issue));
        }
    }
}

pub(crate) fn parse_reply<T: DeserializeOwned>(text: &str) -> Result<T, String> {
    let body = unfenced(text);
    let start = body.find(['{', '[']).ok_or(NO_JSON)?;
    serde_json::Deserializer::from_str(&body[start..])
        .into_iter::<T>()
        .next()
        .ok_or(NO_JSON)?
        .map_err(|error| format!("the reply is not valid JSON: {error}"))
}

pub fn check_cancel(cancel: &AtomicBool) -> Result<(), TaskOutcome> {
    if cancel.load(Ordering::SeqCst) {
        Err(TaskOutcome::Cancelled)
    } else {
        Ok(())
    }
}

pub(crate) fn client_outcome(error: ClientError) -> TaskOutcome {
    match error {
        ClientError::Cancelled => TaskOutcome::Cancelled,
        ClientError::Failed(message) => TaskOutcome::Failed(message),
    }
}

pub fn failed(error: impl std::fmt::Display) -> TaskOutcome {
    TaskOutcome::Failed(error.to_string())
}

pub fn ignore_progress(_: u8) {}

pub fn revisions_of(params: &serde_json::Value) -> PipelineResult<HashMap<String, Revision>> {
    match params.get("revise") {
        None | Some(serde_json::Value::Null) => Ok(HashMap::new()),
        Some(raw) => serde_json::from_value(raw.clone())
            .map_err(|error| PipelineError::invalid(format!("revise is malformed: {error}"))),
    }
}

pub(crate) fn ask_json<T: DeserializeOwned>(
    client: &AgentClient,
    purpose: &str,
    prompt: &str,
    log: &TaskLog,
    cancel: &AtomicBool,
) -> Result<T, TaskOutcome> {
    let text = client
        .complete(purpose, prompt.to_string(), log, &ignore_progress, cancel)
        .map_err(client_outcome)?;
    if let Ok(value) = parse_reply(&text) {
        return Ok(value);
    }
    log.level(LogLevel::Warn, "the reply is not valid JSON, asking again");
    let retry = client
        .complete(
            purpose,
            format!("{prompt}\n\n{RETRY_NOTE}"),
            log,
            &ignore_progress,
            cancel,
        )
        .map_err(client_outcome)?;
    parse_reply(&retry).map_err(|error| TaskOutcome::Failed(format!("{purpose}: {error}")))
}

pub fn attempt_progress(attempt: u32) -> u8 {
    let step = u8::try_from(attempt.saturating_sub(1)).unwrap_or(u8::MAX);
    VERIFY_PROGRESS
        .saturating_add(step.saturating_mul(ATTEMPT_PROGRESS))
        .min(SAVE_PROGRESS - 1)
}

fn retry_review(reviewer: &Reviewer, purpose: &str, prompt: String) -> PipelineCheck {
    match ask(
        reviewer,
        purpose,
        format!("{prompt}\n\n{PARSE_RETRY} {JSON_ONLY}"),
    ) {
        Ok(Some(reply)) => reply_check(reply),
        Ok(None) => invalid_reply("reviewer did not return valid JSON"),
        Err(message) => unavailable(&message),
    }
}

fn ask(reviewer: &Reviewer, purpose: &str, prompt: String) -> Result<Option<ReviewReply>, String> {
    let text = reviewer
        .client
        .complete(
            purpose,
            prompt,
            reviewer.log,
            &ignore_progress,
            reviewer.cancel,
        )
        .map_err(client_message)?;
    Ok(parse_reply(&text).ok())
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

pub fn scored_check(score: f64, mut issues: Vec<PipelineIssue>) -> PipelineCheck {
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

pub fn unavailable(reason: &str) -> PipelineCheck {
    PipelineCheck {
        layer: CheckLayer::Llm,
        pass: true,
        score: None,
        issues: vec![PipelineIssue::new(UNAVAILABLE, reason, None)],
    }
}

pub fn invalid_reply(reason: &str) -> PipelineCheck {
    PipelineCheck {
        layer: CheckLayer::Llm,
        pass: false,
        score: None,
        issues: vec![PipelineIssue::new(INVALID_REPLY, reason, None)],
    }
}

fn client_message(error: ClientError) -> String {
    match error {
        ClientError::Cancelled => "cancelled".to_string(),
        ClientError::Failed(message) => message,
    }
}

fn check_level(check: &PipelineCheck) -> LogLevel {
    if check.pass {
        LogLevel::Ok
    } else {
        LogLevel::Warn
    }
}

fn issue_level(check: &PipelineCheck, issue: &PipelineIssue) -> LogLevel {
    if check.pass || is_app_note(&issue.code) {
        LogLevel::Info
    } else {
        LogLevel::Warn
    }
}

fn check_line(check: &PipelineCheck) -> String {
    let layer = match check.layer {
        CheckLayer::Code => "code check",
        CheckLayer::Llm => "verifier review",
    };
    let verdict = if check.pass { "passed" } else { "failed" };
    match check.score {
        Some(score) => format!(
            "{layer} {verdict}, score {score:.2}, {} issues",
            check.issues.len()
        ),
        None => format!("{layer} {verdict}, {} issues", check.issues.len()),
    }
}

fn issue_line(issue: &PipelineIssue) -> String {
    match issue.label.as_deref().or(issue.target.as_deref()) {
        Some(target) => format!("[{target}] {}", issue.message),
        None => issue.message.clone(),
    }
}

fn unfenced(text: &str) -> &str {
    let Some(open) = text.find(FENCE) else {
        return text;
    };
    let rest = &text[open + FENCE.len()..];
    let body = rest.find('\n').map_or(rest, |line| &rest[line + 1..]);
    body.find(FENCE).map_or(body, |close| &body[..close])
}
