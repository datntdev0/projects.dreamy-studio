use crate::features::pipeline::agent::AgentClient;
use crate::features::pipeline::job::TaskOutcome;
use crate::features::pipeline::jobs::lookbook::batch::kind_name;
use crate::features::pipeline::jobs::lookbook::batch::variant_text;
use crate::features::pipeline::jobs::review::ask_json;
use crate::features::pipeline::log::TaskLog;
use crate::features::pipeline::models::LogLevel;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use serde::Deserialize;
use std::sync::atomic::AtomicBool;

const PURPOSE: &str = "lookbook prompt rewrite";
const PROMPT: &str = include_str!("rewrite.md");
const BASE_ROLE: &str = "base sheet";
const WITH_REFERENCE: &str = "the base sheet of this entry is attached as Image 1";
const NO_REFERENCE: &str = "none";
const FALLBACK_TITLE: &str = "Corrections from the previous attempt (fix every one of them):";
const EMPTY_PROMPT: &str = "the rewritten prompt is empty";

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Rewrite {
    prompt: String,
}

pub struct RewriteSource<'a> {
    pub entry: &'a LookbookEntry,
    pub variant: &'a LookbookVariant,
    pub template: &'a str,
    pub issues: &'a [String],
}

pub struct RewriteAgent<'a> {
    pub client: &'a AgentClient,
    pub log: &'a TaskLog,
    pub cancel: &'a AtomicBool,
}

pub fn rewritten_prompt(
    agent: &RewriteAgent,
    source: &RewriteSource,
) -> Result<String, TaskOutcome> {
    agent.log.line(&format!(
        "rewriting the prompt of {} from {} vision comments",
        source.variant.name,
        source.issues.len()
    ));
    match ask_json::<Rewrite>(
        agent.client,
        PURPOSE,
        &fill(source),
        agent.log,
        agent.cancel,
    ) {
        Ok(reply) if !reply.prompt.trim().is_empty() => Ok(reply.prompt.trim().to_string()),
        Ok(_) => Ok(fallback(agent.log, source, EMPTY_PROMPT)),
        Err(TaskOutcome::Cancelled) => Err(TaskOutcome::Cancelled),
        Err(TaskOutcome::Failed(reason)) => Ok(fallback(agent.log, source, &reason)),
    }
}

fn fill(source: &RewriteSource) -> String {
    let previous = source.variant.prompt.trim();
    PROMPT
        .replace("{{NAME}}", &source.entry.name)
        .replace("{{KIND}}", kind_name(source.entry.kind))
        .replace("{{DESCRIPTION}}", source.entry.description.trim())
        .replace("{{ROLE}}", &role_of(source.variant))
        .replace("{{REFERENCE}}", reference_note(source.variant))
        .replace("{{TEMPLATE}}", source.template)
        .replace(
            "{{PREVIOUS}}",
            if previous.is_empty() {
                source.template
            } else {
                previous
            },
        )
        .replace("{{ISSUES}}", &source.issues.join("\n"))
}

fn role_of(variant: &LookbookVariant) -> String {
    if variant.base {
        BASE_ROLE.to_string()
    } else {
        format!("variant {}", variant_text(variant))
    }
}

fn reference_note(variant: &LookbookVariant) -> &'static str {
    if variant.base {
        NO_REFERENCE
    } else {
        WITH_REFERENCE
    }
}

fn fallback(log: &TaskLog, source: &RewriteSource, reason: &str) -> String {
    log.level(
        LogLevel::Warn,
        &format!("cannot rewrite the prompt ({reason}), appending the raw comments"),
    );
    format!(
        "{}\n{FALLBACK_TITLE}\n{}",
        source.template,
        source.issues.join("\n")
    )
}
