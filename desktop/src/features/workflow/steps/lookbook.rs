pub mod description;
pub mod rewrite;
pub mod visual;

use crate::features::novel::knowledge::models::KnowledgeItem;
use crate::features::novel::knowledge::models::WireKnowledge;
use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use crate::features::preproduction::lookbook::service::LookbookWorkspace;
use crate::features::settings::prompts::styles::ResolvedStyle;
use crate::features::settings::prompts::styles::project_art_style;
use crate::features::workflow::host::WorkflowHost;
use crate::features::workflow::models::WorkflowChapter;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepFailure;
use crate::features::workflow::steps::failure;
use crate::models::error::AppResult;
use serde::Deserialize;
use std::fmt::Display;
use std::path::PathBuf;

pub const BASE_VARIANT: &str = "base";
const BASE_NAME: &str = "Base";
const MAX_KNOWLEDGE_LINES: usize = 60;
const KNOWLEDGE_TYPES: [&str; 4] = ["character", "persona", "location", "artifact"];
const NOTHING: &str = "(none)";
const NO_CHAPTERS: &str = "-";
const NO_VARIANTS: &str = "-";
const VARIANT_SEPARATOR: &str = " ; ";
const VARIANT_DETAIL_SEPARATOR: &str = ": ";
const VARIANT_PREFIX: &str = "v-";
pub const REF_PREFIX: &str = "ref:";
const VARIANT_TARGET_SEPARATOR: &str = "/";

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct VariantDraft {
    pub name: String,
    pub description: String,
}

pub fn describe(error: impl Display) -> String {
    error.to_string()
}

pub fn listing(lines: Vec<String>) -> String {
    if lines.is_empty() {
        NOTHING.to_string()
    } else {
        lines.join("\n")
    }
}

pub fn name_key(name: &str) -> String {
    name.trim().to_lowercase()
}

pub fn target_of(id: &str) -> Option<String> {
    Some(format!("{REF_PREFIX}{id}"))
}

pub fn variant_target(entry_id: &str, variant_id: &str) -> String {
    format!("{REF_PREFIX}{entry_id}{VARIANT_TARGET_SEPARATOR}{variant_id}")
}

pub fn variant_targets_prefix(entry_id: &str) -> String {
    format!("{REF_PREFIX}{entry_id}{VARIANT_TARGET_SEPARATOR}")
}

pub fn kind_label(kind: LookbookKind) -> &'static str {
    match kind {
        LookbookKind::Character => "character",
        LookbookKind::Location => "location",
        LookbookKind::Artifact => "artifact",
    }
}

pub fn entry_line(entry: &LookbookEntry, chapters: &[WorkflowChapter]) -> String {
    format!(
        "- {} | {} | {} | {} | {} | {}",
        entry.id,
        kind_label(entry.kind),
        entry.name,
        entry.description,
        variant_names(entry),
        chapter_numbers(entry, chapters)
    )
}

pub fn extra_variants(entry: &LookbookEntry) -> impl Iterator<Item = &LookbookVariant> {
    entry.variants.iter().filter(|variant| !variant.base)
}

pub fn drafted_variant(book: &mut LookbookBook, draft: &VariantDraft) -> LookbookVariant {
    book.seq += 1;
    LookbookVariant {
        id: format!("{VARIANT_PREFIX}{}", book.seq),
        name: draft.name.trim().to_string(),
        description: draft.description.trim().to_string(),
        ..LookbookVariant::default()
    }
}

pub fn variant_text(variant: &LookbookVariant) -> String {
    let description = variant.description.trim();
    if description.is_empty() {
        variant.name.clone()
    } else {
        format!("{}{VARIANT_DETAIL_SEPARATOR}{description}", variant.name)
    }
}

pub fn knowledge_lines(knowledge: &WireKnowledge, text: &str) -> String {
    listing(
        knowledge
            .items
            .iter()
            .filter_map(|item| entity_line(item, text))
            .take(MAX_KNOWLEDGE_LINES)
            .collect(),
    )
}

pub fn read_book(host: &dyn WorkflowHost, project_id: i64) -> AppResult<LookbookBook> {
    let book = workspace_of(host)?.get(project_id)?;
    Ok(book.unwrap_or_default())
}

pub fn workspace_of(host: &dyn WorkflowHost) -> AppResult<LookbookWorkspace> {
    Ok(LookbookWorkspace::new(host.projects()?))
}

pub fn base_variant(entry: &LookbookEntry) -> Option<&LookbookVariant> {
    entry.variants.iter().find(|variant| variant.base)
}

pub fn blank_base() -> LookbookVariant {
    LookbookVariant {
        id: BASE_VARIANT.to_string(),
        name: BASE_NAME.to_string(),
        base: true,
        ..LookbookVariant::default()
    }
}

pub fn base_position(entry: &mut LookbookEntry) -> usize {
    if let Some(position) = entry.variants.iter().position(|variant| variant.base) {
        return position;
    }
    entry.variants.push(blank_base());
    entry.variants.len() - 1
}

pub fn variant_of<'a>(entry: &'a LookbookEntry, variant_id: &str) -> Option<&'a LookbookVariant> {
    entry
        .variants
        .iter()
        .find(|variant| variant.id == variant_id)
}

pub fn base_image(entry: &LookbookEntry) -> Option<PathBuf> {
    active_image(base_variant(entry)?)
}

pub fn active_image(variant: &LookbookVariant) -> Option<PathBuf> {
    let active = variant.active?;
    let version = variant
        .versions
        .iter()
        .find(|version| version.no == active)?;
    Some(PathBuf::from(&version.path))
}

pub fn art_style_of(ctx: &StepContext) -> Result<String, StepFailure> {
    resolved_style_of(ctx).map(|style| style.prompt())
}

pub fn resolved_style_of(ctx: &StepContext) -> Result<ResolvedStyle, StepFailure> {
    let projects = ctx.host.projects().map_err(failure)?;
    project_art_style(projects, ctx.job.project_id).map_err(failure)
}

fn variant_names(entry: &LookbookEntry) -> String {
    let names: Vec<String> = extra_variants(entry).map(variant_text).collect();
    if names.is_empty() {
        NO_VARIANTS.to_string()
    } else {
        names.join(VARIANT_SEPARATOR)
    }
}

fn chapter_numbers(entry: &LookbookEntry, chapters: &[WorkflowChapter]) -> String {
    let mut numbers: Vec<i64> = chapters
        .iter()
        .filter(|chapter| entry.chapters.contains(&chapter.id))
        .map(|chapter| chapter.seq)
        .collect();
    numbers.sort_unstable();
    if numbers.is_empty() {
        return NO_CHAPTERS.to_string();
    }
    numbers
        .iter()
        .map(i64::to_string)
        .collect::<Vec<_>>()
        .join(",")
}

fn entity_line(item: &KnowledgeItem, text: &str) -> Option<String> {
    let KnowledgeItem::Entity(entity) = item else {
        return None;
    };
    if !KNOWLEDGE_TYPES.contains(&entity.entity_type.as_str()) {
        return None;
    }
    let names: Vec<&str> = std::iter::once(&entity.name)
        .chain(&entity.titles)
        .chain(&entity.aliases)
        .map(String::as_str)
        .filter(|name| !name.is_empty())
        .collect();
    if !names.iter().any(|name| text.contains(name)) {
        return None;
    }
    Some(format!(
        "- {} | {} | {}",
        entity.id,
        entity.entity_type,
        names.join(" / ")
    ))
}
