use crate::features::assistant::catalog::LOOKBOOK_SKILL;
use crate::features::pipeline::agent::AgentClient;
use crate::features::pipeline::job::TaskOutcome;
use crate::features::pipeline::jobs::lookbook::LookbookHost;
use crate::features::pipeline::jobs::lookbook::batch::Batch;
use crate::features::pipeline::jobs::lookbook::batch::BatchQuery;
use crate::features::pipeline::jobs::lookbook::batch::load_batch;
use crate::features::pipeline::jobs::review::ask_json;
use crate::features::pipeline::jobs::script::source::project_of;
use crate::features::pipeline::log::RunLog;
use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookRandomRequest;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use crate::features::preproduction::lookbook::service::LookbookWorkspace;
use crate::features::settings::prompts::styles::project_art_style;
use crate::features::settings::skills::skill_content;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use crate::models::error::BaseErrorCode;
use serde::Deserialize;
use std::sync::atomic::AtomicBool;

const PROMPT: &str = include_str!("random.md");
const PURPOSE: &str = "lookbook random description";
const WRITER_FEATURE: &str = "assistant";
const WRITER_LABEL: &str = "lookbook";
const MAX_CHAPTERS: usize = 3;
const BASE_PART: &str = "entry description";
const BASE_SCOPE: &str = "Describe only the permanent base look of the entry, as the skill says; its variants stay as they are.";
const VARIANT_SCOPE: &str = "Describe only what this variant adds, as the skill says, and keep the look its name stands for; the entry description stays as it is and the variant must differ from the other variants.";
const NO_TEXT: &str = "(none)";
const EMPTY_REPLY: &str = "the agent returned an empty description";
const CANCELLED: &str = "the random description was cancelled";
const MISSING_ENTRY: &str = "the lookbook entry does not exist";
const MISSING_VARIANT: &str = "the lookbook variant does not exist";

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct RandomReply {
    description: String,
}

struct RandomTarget<'a> {
    entry: &'a LookbookEntry,
    variant: &'a LookbookVariant,
    batch: &'a Batch,
    skill: &'a str,
}

pub fn random_description(
    host: &dyn LookbookHost,
    request: &LookbookRandomRequest,
) -> AppResult<String> {
    let style = project_art_style(host.projects()?, request.project_id)?;
    let book = LookbookWorkspace::new(host.projects()?)
        .get(request.project_id)?
        .unwrap_or_default();
    let (entry, variant) = find_target(&book, request)?;
    let batch = entry_batch(host, request.project_id, entry, &style.text)?;
    let skill = skill_content(&host.settings().data_dir(), LOOKBOOK_SKILL);
    let prompt = fill(&RandomTarget {
        entry,
        variant,
        batch: &batch,
        skill: &skill,
    });
    ask(host, &prompt)
}

fn find_target<'a>(
    book: &'a LookbookBook,
    request: &LookbookRandomRequest,
) -> AppResult<(&'a LookbookEntry, &'a LookbookVariant)> {
    let entry = book
        .entries
        .iter()
        .find(|entry| entry.id == request.entry_id)
        .ok_or_else(|| AppError::not_found(MISSING_ENTRY))?;
    let variant = entry
        .variants
        .iter()
        .find(|variant| variant.id == request.variant_id)
        .ok_or_else(|| AppError::not_found(MISSING_VARIANT))?;
    Ok((entry, variant))
}

fn entry_batch(
    host: &dyn LookbookHost,
    project_id: i64,
    entry: &LookbookEntry,
    art_style: &str,
) -> AppResult<Batch> {
    let sources = host.sources().map_err(AppError::invalid)?;
    let project = project_of(&sources, project_id).map_err(AppError::invalid)?;
    let chapter_ids: Vec<String> = entry.chapters.iter().take(MAX_CHAPTERS).cloned().collect();
    load_batch(&BatchQuery {
        sources: &sources,
        project: &project,
        chapter_ids: &chapter_ids,
        art_style,
    })
    .map_err(AppError::invalid)
}

fn fill(target: &RandomTarget) -> String {
    let part = part_of(target.variant);
    PROMPT
        .replace("{{SKILL}}", target.skill.trim())
        .replace("{{PART}}", &part)
        .replace("{{SCOPE}}", scope_of(target.variant))
        .replace("{{WORLD}}", &target.batch.world)
        .replace("{{CHAPTERS}}", &target.batch.listing())
        .replace("{{KNOWLEDGE}}", &target.batch.knowledge_lines())
        .replace("{{ENTRY}}", &target.batch.entry_line(target.entry))
        .replace("{{CURRENT}}", current_text(target.entry, target.variant))
}

fn part_of(variant: &LookbookVariant) -> String {
    if variant.base {
        BASE_PART.to_string()
    } else {
        format!("description of the variant \"{}\"", variant.name.trim())
    }
}

fn scope_of(variant: &LookbookVariant) -> &'static str {
    if variant.base {
        BASE_SCOPE
    } else {
        VARIANT_SCOPE
    }
}

fn current_text<'a>(entry: &'a LookbookEntry, variant: &'a LookbookVariant) -> &'a str {
    let text = if variant.base {
        entry.description.trim()
    } else {
        variant.description.trim()
    };
    if text.is_empty() { NO_TEXT } else { text }
}

fn ask(host: &dyn LookbookHost, prompt: &str) -> AppResult<String> {
    let client = AgentClient::new(host.settings(), WRITER_FEATURE, WRITER_LABEL);
    let log = RunLog::none().task(0, WRITER_LABEL);
    let reply: RandomReply =
        ask_json(&client, PURPOSE, prompt, &log, &AtomicBool::new(false)).map_err(outcome_error)?;
    let description = reply.description.trim();
    if description.is_empty() {
        return Err(AppError::invalid(EMPTY_REPLY));
    }
    Ok(description.to_string())
}

fn outcome_error(outcome: TaskOutcome) -> AppError {
    match outcome {
        TaskOutcome::Failed(reason) => AppError::from_base(BaseErrorCode::Task, reason),
        TaskOutcome::Cancelled => AppError::from_base(BaseErrorCode::Task, CANCELLED),
    }
}
