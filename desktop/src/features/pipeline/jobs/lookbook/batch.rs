use crate::features::novel::knowledge::models::KnowledgeItem;
use crate::features::novel::knowledge::models::WireKnowledge;
use crate::features::pipeline::jobs::script::source::ChapterSource;
use crate::features::pipeline::jobs::script::source::chapter_source;
use crate::features::pipeline::jobs::script::source::novel_of;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use crate::features::project::models::ProjectSummary;
use crate::mcp::sources::Sources;
use crate::mcp::sources::knowledge_lang;
use serde_json::Value;
use std::collections::HashMap;
use std::collections::HashSet;

pub const REF_PREFIX: &str = "ref:";
const MAX_KNOWLEDGE_LINES: usize = 60;
const KNOWLEDGE_TYPES: [&str; 4] = ["character", "persona", "location", "artifact"];
const NOTHING: &str = "(none)";
const NO_CHAPTERS: &str = "-";
const NO_VARIANTS: &str = "-";
const VARIANT_SEPARATOR: &str = " ; ";
const VARIANT_DETAIL_SEPARATOR: &str = ": ";

pub struct BatchChapter {
    pub id: String,
    pub seq: i64,
    pub source: ChapterSource,
}

pub struct Batch {
    pub chapters: Vec<BatchChapter>,
    pub knowledge: WireKnowledge,
    pub world: String,
    pub sequence: HashMap<String, i64>,
}

pub struct BatchQuery<'a> {
    pub sources: &'a Sources,
    pub project: &'a ProjectSummary,
    pub chapter_ids: &'a [String],
    pub art_style: &'a str,
}

impl Batch {
    pub fn text(&self) -> String {
        self.chapters
            .iter()
            .map(|item| item.source.text())
            .collect::<Vec<_>>()
            .join("\n")
    }

    pub fn listing(&self) -> String {
        self.chapters
            .iter()
            .map(chapter_block)
            .collect::<Vec<_>>()
            .join("\n")
    }

    pub fn ids(&self) -> Vec<String> {
        self.chapters.iter().map(|item| item.id.clone()).collect()
    }

    pub fn resolve(&self, numbers: &[Value]) -> Vec<String> {
        numbers
            .iter()
            .filter_map(seq_of)
            .filter_map(|seq| self.chapters.iter().find(|item| item.seq == seq))
            .map(|item| item.id.clone())
            .collect()
    }

    pub fn kb_ids(&self) -> HashSet<&str> {
        self.knowledge.items.iter().filter_map(entity_id).collect()
    }

    pub fn knowledge_lines(&self) -> String {
        let text = self.text();
        listing(
            self.knowledge
                .items
                .iter()
                .filter_map(|item| entity_line(item, &text))
                .take(MAX_KNOWLEDGE_LINES)
                .collect(),
        )
    }

    pub fn entry_line(&self, entry: &LookbookEntry) -> String {
        format!(
            "- {} | {} | {} | {} | {} | {}",
            entry.id,
            kind_name(entry.kind),
            entry.name,
            entry.description,
            variant_names(entry),
            self.chapter_numbers(entry)
        )
    }

    pub fn entry_lines(&self, entries: &[&LookbookEntry]) -> String {
        listing(entries.iter().map(|entry| self.entry_line(entry)).collect())
    }

    fn chapter_numbers(&self, entry: &LookbookEntry) -> String {
        let mut numbers: Vec<i64> = entry
            .chapters
            .iter()
            .filter_map(|id| self.sequence.get(id).copied())
            .collect();
        if numbers.is_empty() {
            return NO_CHAPTERS.to_string();
        }
        numbers.sort_unstable();
        numbers
            .iter()
            .map(i64::to_string)
            .collect::<Vec<_>>()
            .join(",")
    }
}

pub fn load_batch(query: &BatchQuery) -> Result<Batch, String> {
    let sequence = chapter_sequence(query.sources, query.project)?;
    let mut chapters = Vec::new();
    for id in query.chapter_ids {
        let source = chapter_source(query.sources, query.project, id)?;
        if !source.paragraphs.is_empty() {
            chapters.push(BatchChapter {
                id: id.clone(),
                seq: sequence.get(id).copied().unwrap_or_default(),
                source,
            });
        }
    }
    chapters.sort_by_key(|item| item.seq);
    let knowledge = query
        .sources
        .knowledge
        .get(novel_of(query.project)?, knowledge_lang(query.project))?;
    Ok(Batch {
        chapters,
        knowledge,
        world: world_of(query.project, query.art_style),
        sequence,
    })
}

pub fn listing(lines: Vec<String>) -> String {
    if lines.is_empty() {
        NOTHING.to_string()
    } else {
        lines.join("\n")
    }
}

pub fn kind_name(kind: LookbookKind) -> &'static str {
    match kind {
        LookbookKind::Character => "character",
        LookbookKind::Location => "location",
        LookbookKind::Artifact => "artifact",
    }
}

pub fn name_key(name: &str) -> String {
    name.trim().to_lowercase()
}

pub fn target_of(id: &str) -> Option<String> {
    Some(format!("{REF_PREFIX}{id}"))
}

pub fn extra_variants(entry: &LookbookEntry) -> impl Iterator<Item = &LookbookVariant> {
    entry.variants.iter().filter(|variant| !variant.base)
}

fn chapter_sequence(
    sources: &Sources,
    project: &ProjectSummary,
) -> Result<HashMap<String, i64>, String> {
    Ok(sources
        .novels
        .chapters(novel_of(project)?)?
        .into_iter()
        .map(|chapter| (chapter.id, chapter.seq))
        .collect())
}

fn world_of(project: &ProjectSummary, art_style: &str) -> String {
    let mut lines = vec![format!("- Project: {}", project.name.trim())];
    if !project.description.trim().is_empty() {
        lines.push(format!("- About: {}", project.description.trim()));
    }
    lines.push(format!("- Art style: {art_style}"));
    lines.join("\n")
}

fn chapter_block(item: &BatchChapter) -> String {
    format!(
        "### Ch.{}: {}\n\n{}\n",
        item.seq,
        item.source.title,
        item.source.text()
    )
}

fn seq_of(value: &Value) -> Option<i64> {
    match value {
        Value::Number(number) => number.as_i64(),
        Value::String(text) => text
            .chars()
            .filter(char::is_ascii_digit)
            .collect::<String>()
            .parse()
            .ok(),
        _ => None,
    }
}

fn entity_id(item: &KnowledgeItem) -> Option<&str> {
    match item {
        KnowledgeItem::Entity(entity) => Some(entity.id.as_str()),
        KnowledgeItem::Fact(_) => None,
    }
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

fn variant_names(entry: &LookbookEntry) -> String {
    let names: Vec<String> = extra_variants(entry).map(variant_text).collect();
    if names.is_empty() {
        NO_VARIANTS.to_string()
    } else {
        names.join(VARIANT_SEPARATOR)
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
