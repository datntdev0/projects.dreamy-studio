use crate::features::novel::knowledge::models::KnowledgeItem;
use crate::features::preproduction::lookbook::diff::LookbookIncoming;
use crate::features::preproduction::lookbook::diff::LookbookIssue;
use crate::features::preproduction::lookbook::diff::LookbookNewEntry;
use crate::features::preproduction::lookbook::diff::LookbookNewVariant;
use crate::features::preproduction::lookbook::diff::LookbookProposal;
use crate::features::preproduction::lookbook::diff::LookbookVariantText;
use crate::features::preproduction::lookbook::diff::incoming_issues;
use crate::features::preproduction::lookbook::diff::lookbook_diff;
use crate::features::preproduction::lookbook::diff::preview;
use crate::features::preproduction::lookbook::diff::proposed_entry_id;
use crate::features::preproduction::lookbook::diff::target_entry;
use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use crate::features::project::models::ProjectSummary;
use crate::mcp::contract::ActionProposal;
use crate::mcp::contract::ToolEffect;
use crate::mcp::sources::Sources;
use crate::mcp::sources::knowledge_lang;
use crate::mcp::tools::ToolContext;
use crate::mcp::tools::ToolOutput;
use crate::mcp::tools::helpers::args::optional_int;
use crate::mcp::tools::helpers::args::optional_str;
use crate::mcp::tools::helpers::args::output;
use crate::mcp::tools::helpers::args::required_int;
use crate::mcp::tools::helpers::args::required_str;
use crate::mcp::tools::helpers::paging::next_position;
use crate::mcp::tools::helpers::paging::page_bounds;
use crate::mcp::tools::helpers::scope::find_project;
use serde::Deserialize;
use serde_json::Value;
use serde_json::json;

const NO_CHANGE: &str = "the proposal changes no description";
const KB_FIELD: &str = "kbId";
const NEW_ENTRY_KEYS: [&str; 3] = ["kind", "name", "kbId"];

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct VariantArg {
    variant_id: String,
    description: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NewVariantArg {
    name: String,
    description: String,
}

pub(super) fn read_project_lookbook(
    args: &Value,
    ctx: &ToolContext,
    sources: &Sources,
) -> Result<ToolOutput, String> {
    if optional_str(args, "entryId")?.is_some() {
        return read_entry(args, ctx, sources);
    }
    let (project, book) = project_book(args, ctx, sources)?;
    let kind = optional_kind(args)?;
    let entries: Vec<&LookbookEntry> = book
        .entries
        .iter()
        .filter(|entry| kind.is_none_or(|wanted| entry.kind == wanted))
        .collect();
    let total = entries.len();
    let (start, end) = page_bounds(
        total,
        optional_int(args, "from")?,
        optional_int(args, "to")?,
    );
    let page: Vec<Value> = entries[start.saturating_sub(1)..end]
        .iter()
        .map(|entry| summary_json(&book, entry))
        .collect();
    let label = format!(
        "read_project_lookbook(project {}) → {}/{total} entry",
        project.id,
        page.len()
    );
    let value = json!({
        "projectId": project.id,
        "total": total,
        "entries": page,
        "next": next_position(end, total),
    });
    Ok(output(value, label))
}

pub(super) fn diff_project_lookbook(
    args: &Value,
    ctx: &ToolContext,
    sources: &Sources,
) -> Result<ToolOutput, String> {
    let summary = required_str(args, "summary")?;
    let (project, book) = project_book(args, ctx, sources)?;
    let incoming = LookbookIncoming {
        entry: new_entry(args)?,
        description: optional_str(args, "description")?,
        variants: variant_texts(args)?,
        added: new_variants(args)?,
    }
    .trimmed();
    let entry_id = match &incoming.entry {
        Some(new) => proposed_entry_id(&book, new),
        None => required_str(args, "entryId")?,
    };
    let entry = target_entry(&book, &entry_id, &incoming)?;
    let prefix = format!(
        "diff_project_lookbook(project {}, {})",
        project.id, entry.id
    );
    let mut issues = incoming_issues(&book, &entry, &incoming);
    issues.extend(kb_issue(&project, sources, &incoming)?);
    let diff = lookbook_diff(&entry, &incoming);
    if issues.is_empty() && diff.stats.changed == 0 && diff.stats.added == 0 {
        issues.push(LookbookIssue::general(NO_CHANGE));
    }
    if !issues.is_empty() {
        return Ok(rejected(&issues, prefix));
    }
    let label = format!("{prefix} → +{} ~{}", diff.stats.added, diff.stats.changed);
    let value = json!({
        "ok": true,
        "errors": [],
        "stats": diff.stats,
        "preview": preview(&diff),
    });
    let proposal = LookbookProposal {
        project_id: project.id,
        entry_id: entry.id.clone(),
        entry_kind: entry.kind,
        entry_name: entry.name.clone(),
        summary,
        diff,
        incoming,
    };
    let mut result = output(value, label);
    result
        .effects
        .push(ToolEffect::Proposal(ActionProposal::Lookbook(proposal)));
    Ok(result)
}

fn read_entry(args: &Value, ctx: &ToolContext, sources: &Sources) -> Result<ToolOutput, String> {
    let (project, book) = project_book(args, ctx, sources)?;
    let entry = find_entry(&book, &required_str(args, "entryId")?)?;
    let label = format!(
        "read_project_lookbook(project {}, {}) → {} variant",
        project.id,
        entry.id,
        entry.variants.len()
    );
    let variants: Vec<Value> = entry.variants.iter().map(variant_json).collect();
    let value = json!({
        "projectId": project.id,
        "entryId": entry.id,
        "kind": entry.kind,
        "name": entry.name,
        "kbId": entry.kb_id,
        "group": group_name(&book, entry),
        "description": entry.description,
        "chapters": entry.chapters,
        "variants": variants,
    });
    Ok(output(value, label))
}

fn rejected(issues: &[LookbookIssue], prefix: String) -> ToolOutput {
    let label = format!("{prefix} → {} lỗi", issues.len());
    let value = json!({
        "ok": false,
        "errors": issues,
    });
    output(value, label)
}

fn project_book(
    args: &Value,
    ctx: &ToolContext,
    sources: &Sources,
) -> Result<(ProjectSummary, LookbookBook), String> {
    let project_id = required_int(args, "projectId")?;
    let project = find_project(ctx, sources.projects.as_ref(), project_id)?;
    let book = sources.details.lookbook(project.id)?.unwrap_or_default();
    Ok((project, book))
}

fn find_entry<'a>(book: &'a LookbookBook, entry_id: &str) -> Result<&'a LookbookEntry, String> {
    book.entries
        .iter()
        .find(|entry| entry.id == entry_id)
        .ok_or_else(|| format!("lookbook entry {entry_id} not found"))
}

fn new_entry(args: &Value) -> Result<Option<LookbookNewEntry>, String> {
    if optional_str(args, "entryId")?.is_some() {
        if NEW_ENTRY_KEYS.iter().any(|key| has_value(args, key)) {
            return Err(
                "send `entryId` to change an entry, or `kind` and `name` without `entryId` to create one"
                    .to_string(),
            );
        }
        return Ok(None);
    }
    let kind = optional_kind(args)?
        .ok_or_else(|| "a new entry needs `kind`; send `entryId` to change an entry".to_string())?;
    Ok(Some(LookbookNewEntry {
        kind,
        name: required_str(args, "name")?,
        kb_id: optional_str(args, "kbId")?,
    }))
}

fn has_value(args: &Value, key: &str) -> bool {
    args.get(key).is_some_and(|value| !value.is_null())
}

fn kb_issue(
    project: &ProjectSummary,
    sources: &Sources,
    incoming: &LookbookIncoming,
) -> Result<Option<LookbookIssue>, String> {
    let Some(kb_id) = incoming
        .entry
        .as_ref()
        .and_then(|entry| entry.kb_id.as_deref())
    else {
        return Ok(None);
    };
    let Some(novel_id) = project.novel_id else {
        return Ok(Some(LookbookIssue::field(
            KB_FIELD,
            "the project has no linked novel",
        )));
    };
    let lang = knowledge_lang(project);
    let knowledge = sources.knowledge.get(novel_id, lang)?;
    if knowledge.items.iter().any(|item| is_entity(item, kb_id)) {
        return Ok(None);
    }
    Ok(Some(LookbookIssue::field(
        KB_FIELD,
        format!("no entity {kb_id} in the {lang} knowledge base"),
    )))
}

fn is_entity(item: &KnowledgeItem, kb_id: &str) -> bool {
    matches!(item, KnowledgeItem::Entity(entity) if entity.id == kb_id)
}

fn optional_kind(args: &Value) -> Result<Option<LookbookKind>, String> {
    optional_str(args, "kind")?
        .map(|kind| {
            serde_json::from_value(Value::String(kind.clone()))
                .map_err(|_| format!("unknown lookbook kind '{kind}'"))
        })
        .transpose()
}

fn variant_texts(args: &Value) -> Result<Vec<LookbookVariantText>, String> {
    match args.get("variants") {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(value) => {
            let items: Vec<VariantArg> = serde_json::from_value(value.clone())
                .map_err(|error| format!("argument 'variants': {error}"))?;
            Ok(items.into_iter().map(variant_text).collect())
        }
    }
}

fn new_variants(args: &Value) -> Result<Vec<LookbookNewVariant>, String> {
    match args.get("newVariants") {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(value) => {
            let items: Vec<NewVariantArg> = serde_json::from_value(value.clone())
                .map_err(|error| format!("argument 'newVariants': {error}"))?;
            Ok(items.into_iter().map(new_variant).collect())
        }
    }
}

fn new_variant(item: NewVariantArg) -> LookbookNewVariant {
    LookbookNewVariant {
        name: item.name,
        description: item.description,
    }
}

fn variant_text(item: VariantArg) -> LookbookVariantText {
    LookbookVariantText {
        id: item.variant_id,
        description: item.description,
    }
}

fn group_name<'a>(book: &'a LookbookBook, entry: &LookbookEntry) -> Option<&'a str> {
    let group_id = entry.group_id.as_deref()?;
    book.groups
        .iter()
        .find(|group| group.id == group_id)
        .map(|group| group.name.as_str())
}

fn summary_json(book: &LookbookBook, entry: &LookbookEntry) -> Value {
    json!({
        "entryId": entry.id,
        "kind": entry.kind,
        "name": entry.name,
        "group": group_name(book, entry),
        "variants": entry.variants.len(),
        "described": !entry.description.trim().is_empty(),
    })
}

fn variant_json(variant: &LookbookVariant) -> Value {
    json!({
        "variantId": variant.id,
        "name": variant.name,
        "base": variant.base,
        "description": variant.description,
    })
}

pub(super) fn definitions() -> Vec<Value> {
    vec![
        json!({
            "name": "read_project_lookbook",
            "description": "List the lookbook entries of a project (characters, locations, artifacts), or read one entry with its description and variants.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "projectId": { "type": "integer" },
                    "entryId": { "type": "string", "description": "Leave out to list the entries." },
                    "kind": { "type": "string", "enum": ["character", "location", "artifact"], "description": "Only list entries of this kind." },
                    "from": { "type": "integer", "description": "First 1-based position of the page." },
                    "to": { "type": "integer", "description": "Last 1-based position of the page." }
                },
                "required": ["projectId"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "diff_project_lookbook",
            "description": "Check new descriptions for one lookbook entry and its variants, new variants, or a new entry, and preview the diff against the saved lookbook. Never writes; a valid diff becomes a proposal card the user accepts or rejects.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "projectId": { "type": "integer" },
                    "entryId": { "type": "string", "description": "The entry to change. Leave out to create a new entry with `kind`, `name` and `description`." },
                    "kind": { "type": "string", "enum": ["character", "location", "artifact"], "description": "Kind of the new entry. Only without `entryId`." },
                    "name": { "type": "string", "description": "Name of the new entry. Only without `entryId`." },
                    "kbId": { "type": "string", "description": "Knowledge base entity id the new entry stands for. Only without `entryId`." },
                    "description": { "type": "string", "description": "The new description of the entry. Required for a new entry; leave out to keep the current one." },
                    "variants": {
                        "type": "array",
                        "description": "New descriptions of non-base variants. Variants left out keep their description.",
                        "items": {
                            "type": "object",
                            "properties": {
                                "variantId": { "type": "string" },
                                "description": { "type": "string" }
                            },
                            "required": ["variantId", "description"],
                            "additionalProperties": false
                        }
                    },
                    "newVariants": {
                        "type": "array",
                        "description": "Variants to add to the entry, each with a name unique in the entry and a description.",
                        "items": {
                            "type": "object",
                            "properties": {
                                "name": { "type": "string" },
                                "description": { "type": "string" }
                            },
                            "required": ["name", "description"],
                            "additionalProperties": false
                        }
                    },
                    "summary": { "type": "string", "description": "One or two sentences for the user about what the change does and why." }
                },
                "required": ["projectId", "summary"],
                "additionalProperties": false
            }
        }),
    ]
}
