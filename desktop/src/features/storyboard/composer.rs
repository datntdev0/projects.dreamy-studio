use crate::features::pipeline::agent::AgentClient;
use crate::features::pipeline::agent::ClientError;
use crate::features::pipeline::log::RunLog;
use crate::features::settings::repository::SettingsRepository;
use crate::features::storyboard::models::StoryboardComposeRequest;
use crate::models::error::AppError;
use crate::models::error::AppErrorCode;
use crate::models::error::AppResult;
use std::sync::atomic::AtomicBool;

const FEATURE: &str = "assistant";
const LABEL: &str = "the Assistant";
const PURPOSE: &str = "storyboard prompt";
const TASK_LABEL: &str = "storyboard";
const FENCE: &str = "```";
const UNKNOWN: &str = "(unknown)";
const QUOTES: [char; 2] = ['"', '\''];

#[derive(Debug, Clone)]
pub struct SceneComposer {
    client: AgentClient,
}

impl SceneComposer {
    pub fn new(repository: SettingsRepository) -> Self {
        Self {
            client: AgentClient::new(repository, FEATURE, LABEL),
        }
    }

    pub fn compose(&self, request: &StoryboardComposeRequest) -> AppResult<String> {
        let log = RunLog::none().task(0, TASK_LABEL);
        let cancel = AtomicBool::new(false);
        let reply = self
            .client
            .complete(PURPOSE, build_request(request), &log, &|_| {}, &cancel)
            .map_err(agent_failure)?;
        let prompt = clean_prompt(&reply);
        if prompt.is_empty() {
            return Err(backend_failure(format!("{LABEL} returned an empty prompt")));
        }
        Ok(prompt)
    }
}

fn build_request(request: &StoryboardComposeRequest) -> String {
    format!(
        "You write ONE prompt for an image generator that draws a storyboard sheet.\n\
         The sheet is a 3×3 grid of 16:9 panels separated by thin white gutters on a white page, \
         read left to right and top to bottom.\n\
         Write the prompt as plain lines:\n\
         - The first line sets the overall style, setting and mood of the whole sheet.\n\
         - Then write one line per panel: \"Panel n: <shot size>, <camera angle> — <action>.\"\n\
         Use only as many panels as the scene really needs, from 1 to 9, numbered consecutively from Panel 1. \
         If fewer than 9 panels are used, end with a line saying that the remaining panels are left blank white.\n\
         Keep the characters, costumes and setting consistent across the panels.\n\n\
         Scene data:\n\
         - chapter: {}\n\
         - scene: {}\n\
         - description: {}\n\n\
         Reply with the prompt only: no title, no quotes, no markdown, no explanation. Do not use tools.",
        value_or_unknown(&request.chapter_title),
        value_or_unknown(&request.title),
        value_or_unknown(&request.description)
    )
}

fn clean_prompt(reply: &str) -> String {
    let lines: Vec<&str> = reply_lines(reply)
        .into_iter()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .collect();
    lines
        .join("\n")
        .trim_matches(|c: char| QUOTES.contains(&c) || c.is_whitespace())
        .to_string()
}

fn reply_lines(text: &str) -> Vec<&str> {
    text.lines()
        .filter(|line| !line.trim_start().starts_with(FENCE))
        .collect()
}

fn value_or_unknown(value: &str) -> &str {
    let trimmed = value.trim();
    if trimmed.is_empty() { UNKNOWN } else { trimmed }
}

fn backend_failure(detail: String) -> AppError {
    AppError::new(AppErrorCode::BackendFailed, detail)
}

fn agent_failure(error: ClientError) -> AppError {
    match error {
        ClientError::Failed(message) => backend_failure(message),
        ClientError::Cancelled => backend_failure("cancelled".to_string()),
    }
}
