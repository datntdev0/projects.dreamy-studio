use crate::features::artstyle::models::ArtRecipe;
use crate::features::artstyle::models::ArtRecipeKind;
use crate::features::artstyle::models::ArtStyle;
use crate::features::artstyle::rules::clean_reply;
use crate::features::artstyle::rules::compose_prompt;
use crate::features::artstyle::rules::substitute;
use crate::features::artstyle::rules::variables;
use crate::features::pipeline::agent::AgentClient;
use crate::features::pipeline::agent::ClientError;
use crate::features::pipeline::log::RunLog;
use crate::features::project::models::ProjectError;
use crate::features::project::models::ProjectErrorCode;
use crate::features::project::models::ProjectResult;
use crate::features::settings::agent::spec;
use crate::features::settings::repository::SettingsRepository;
use std::collections::BTreeMap;
use std::sync::atomic::AtomicBool;

const FEATURE: &str = "assistant";
const LABEL: &str = "the Assistant";
const PURPOSE: &str = "art style prompt";
const TASK_LABEL: &str = "art style";
const UNKNOWN: &str = "(unknown)";

#[derive(Debug, Clone)]
pub struct PromptComposer {
    client: AgentClient,
}

impl PromptComposer {
    pub fn new(repository: SettingsRepository) -> Self {
        Self {
            client: AgentClient::new(repository, FEATURE, LABEL),
        }
    }

    pub fn compose(
        &self,
        style: &ArtStyle,
        kind: ArtRecipeKind,
        recipe: &ArtRecipe,
        input: &BTreeMap<String, String>,
    ) -> ProjectResult<(String, String)> {
        let log = RunLog::none().task(0, TASK_LABEL);
        let cancel = AtomicBool::new(false);
        let request = build_request(style, kind, recipe, input);
        let reply = self
            .client
            .complete(PURPOSE, request, &log, &|_| {}, &cancel)
            .map_err(agent_failure)?;
        let body = clean_reply(&reply);
        if body.is_empty() {
            return Err(backend_failure(format!("{LABEL} returned an empty prompt")));
        }
        let provider = self.client.provider().map_err(agent_failure)?;
        Ok((compose_prompt(recipe, &body), display_name(&provider)))
    }
}

fn build_request(
    style: &ArtStyle,
    kind: ArtRecipeKind,
    recipe: &ArtRecipe,
    input: &BTreeMap<String, String>,
) -> String {
    format!(
        "You write one prompt for an image generator.\n\
         Follow these instructions from the art style \"{}\":\n\
         {}\n\n\
         Story data:\n\
         {}\n\n\
         Reply with the prompt text only: no title, no quotes, no markdown, no explanation. Do not use tools.",
        style.name,
        substitute(&recipe.instruction, input),
        story_lines(kind, input)
    )
}

fn story_lines(kind: ArtRecipeKind, input: &BTreeMap<String, String>) -> String {
    variables(kind)
        .iter()
        .map(|name| format!("- {name}: {}", story_value(input.get(*name))))
        .collect::<Vec<_>>()
        .join("\n")
}

fn story_value(value: Option<&String>) -> &str {
    match value.map(|text| text.trim()) {
        Some(text) if !text.is_empty() => text,
        _ => UNKNOWN,
    }
}

fn display_name(id: &str) -> String {
    spec(id).map_or_else(|| id.to_string(), |cli| cli.name.to_string())
}

pub fn backend_failure(detail: String) -> ProjectError {
    ProjectError::new(ProjectErrorCode::BackendFailed, detail)
}

pub fn agent_failure(error: ClientError) -> ProjectError {
    match error {
        ClientError::Failed(message) => backend_failure(message),
        ClientError::Cancelled => backend_failure("cancelled".to_string()),
    }
}
