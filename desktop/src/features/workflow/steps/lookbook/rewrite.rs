use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use crate::features::workflow::agent::ask_json;
use crate::features::workflow::models::LogLevel;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::steps::lookbook::kind_label;
use crate::features::workflow::steps::lookbook::variant_target;
use crate::features::workflow::steps::lookbook::variant_text;
use serde::Deserialize;

const PURPOSE: &str = "workflow lookbook prompt rewrite";
const PROMPT: &str = include_str!("../../prompts/lookbook-visual-rewrite.md");
const SCORE_ISSUE: &str = "vision_score";
const BASE_ROLE: &str = "base sheet";
const WITH_REFERENCE: &str = "the base sheet of this entry is attached as Image 1";
const NO_REFERENCE: &str = "none";
const FALLBACK_TITLE: &str = "Corrections from the previous attempt (fix every one of them):";

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Rewrite {
    prompt: String,
}

pub struct RewriteSource<'a> {
    pub entry: &'a LookbookEntry,
    pub variant: &'a LookbookVariant,
    pub template: &'a str,
}

pub fn rewritten_prompt(ctx: &StepContext, source: &RewriteSource) -> String {
    let issues = issues_of(ctx, source);
    if issues.is_empty() {
        return source.template.to_string();
    }
    ctx.reporter.log(
        LogLevel::Info,
        &format!("viết lại prompt {} theo nhận xét vision", source.variant.id),
    );
    match ask_json::<Rewrite>(ctx, PURPOSE, &fill(source, &issues)) {
        Ok(reply) if !reply.prompt.trim().is_empty() => reply.prompt.trim().to_string(),
        Ok(_) => fallback(ctx, source, &issues, "prompt rỗng"),
        Err(failure) => fallback(ctx, source, &issues, failure.message()),
    }
}

fn issues_of(ctx: &StepContext, source: &RewriteSource) -> Vec<String> {
    let target = variant_target(&source.entry.id, &source.variant.id);
    ctx.job
        .feedback
        .iter()
        .filter(|issue| issue.code != SCORE_ISSUE && issue.target.as_deref() == Some(&target))
        .map(|issue| format!("- {}", issue.message))
        .collect()
}

fn fill(source: &RewriteSource, issues: &[String]) -> String {
    let previous = source.variant.prompt.trim();
    PROMPT
        .replace("{{NAME}}", &source.entry.name)
        .replace("{{KIND}}", kind_label(source.entry.kind))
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
        .replace("{{ISSUES}}", &issues.join("\n"))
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

fn fallback(ctx: &StepContext, source: &RewriteSource, issues: &[String], reason: &str) -> String {
    ctx.reporter.log(
        LogLevel::Warn,
        &format!("không viết lại được prompt ({reason}), dùng nhận xét thô"),
    );
    format!(
        "{}\n{FALLBACK_TITLE}\n{}",
        source.template,
        issues.join("\n")
    )
}
