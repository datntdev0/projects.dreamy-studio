use crate::features::pipeline::agent::AgentClient;
use crate::features::pipeline::agent::ClientError;
use crate::features::pipeline::agent::Extras;
use crate::features::pipeline::log::RunLog;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepFailure;
use serde::de::DeserializeOwned;
use std::path::PathBuf;

pub const WRITER_FEATURE: &str = "workflow";
pub const VERIFIER_FEATURE: &str = "verifier";
const VISION_CLI: &str = "codex";
const IMAGE_ARG: &str = "--image=";
const LOG_LABEL: &str = "workflow";
const FENCE: &str = "```";
const RETRY_NOTE: &str = "Your previous reply was not valid JSON. Reply with ONLY the JSON object.";

pub struct WorkflowAgent {
    writer: AgentClient,
    verifier: AgentClient,
}

impl WorkflowAgent {
    pub fn of(ctx: &StepContext) -> Self {
        let settings = ctx.host.settings();
        Self {
            writer: AgentClient::new(settings.clone(), WRITER_FEATURE, WRITER_FEATURE),
            verifier: AgentClient::new(settings, VERIFIER_FEATURE, VERIFIER_FEATURE),
        }
    }

    pub fn write(
        &self,
        ctx: &StepContext,
        purpose: &str,
        prompt: String,
    ) -> Result<String, StepFailure> {
        ask(&self.writer, ctx, purpose, prompt, &Extras::default())
    }

    pub fn review(
        &self,
        ctx: &StepContext,
        purpose: &str,
        prompt: String,
    ) -> Result<String, StepFailure> {
        ask(&self.verifier, ctx, purpose, prompt, &Extras::default())
    }

    pub fn can_look(&self) -> bool {
        self.vision_client().is_some()
    }

    pub fn look(
        &self,
        ctx: &StepContext,
        purpose: &str,
        prompt: String,
        images: &[PathBuf],
    ) -> Result<String, StepFailure> {
        let client = self
            .vision_client()
            .ok_or_else(|| StepFailure::failed("no Codex agent is set for vision checks"))?;
        let paths: Vec<String> = images
            .iter()
            .map(|path| path.to_string_lossy().into_owned())
            .collect();
        let extras = Extras {
            args: vec![format!("{IMAGE_ARG}{}", paths.join(","))],
            env: Vec::new(),
        };
        ask(client, ctx, purpose, prompt, &extras)
    }

    fn vision_client(&self) -> Option<&AgentClient> {
        [&self.verifier, &self.writer]
            .into_iter()
            .find(|client| client.provider().is_ok_and(|id| id == VISION_CLI))
    }
}

pub fn ask_json<T: DeserializeOwned>(
    ctx: &StepContext,
    purpose: &str,
    prompt: &str,
) -> Result<T, StepFailure> {
    let agent = WorkflowAgent::of(ctx);
    let reply = agent.write(ctx, purpose, prompt.to_string())?;
    if let Ok(parsed) = parse_reply(&reply) {
        return Ok(parsed);
    }
    let retry = agent.write(
        ctx,
        purpose,
        format!(
            "{prompt}

{RETRY_NOTE}"
        ),
    )?;
    parse_reply(&retry).map_err(|error| StepFailure::failed(format!("{purpose}: {error}")))
}

pub fn parse_reply<T: DeserializeOwned>(text: &str) -> Result<T, String> {
    let body = unfenced(text);
    let start = body.find(['{', '[']).ok_or("the reply has no JSON")?;
    let end = body.rfind(['}', ']']).ok_or("the reply has no JSON")?;
    if end < start {
        return Err("the reply has no JSON".to_string());
    }
    serde_json::from_str(&body[start..=end])
        .map_err(|error| format!("the reply is not valid JSON: {error}"))
}

fn unfenced(text: &str) -> &str {
    let Some(open) = text.find(FENCE) else {
        return text;
    };
    let rest = &text[open + FENCE.len()..];
    let body = rest.find('\n').map_or(rest, |line| &rest[line + 1..]);
    body.find(FENCE).map_or(body, |close| &body[..close])
}

fn ask(
    client: &AgentClient,
    ctx: &StepContext,
    purpose: &str,
    prompt: String,
    extras: &Extras,
) -> Result<String, StepFailure> {
    let log = RunLog::none().task(0, LOG_LABEL);
    client
        .complete_with(purpose, prompt, &log, &ignore_progress, ctx.cancel, extras)
        .map_err(step_failure)
}

fn step_failure(error: ClientError) -> StepFailure {
    match error {
        ClientError::Cancelled => StepFailure::Cancelled,
        ClientError::Failed(message) => StepFailure::Failed(message),
    }
}

fn ignore_progress(_: u8) {}
