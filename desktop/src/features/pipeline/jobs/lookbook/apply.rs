use crate::features::pipeline::jobs::lookbook::batch::Batch;
use crate::features::pipeline::jobs::lookbook::batch::kind_name;
use crate::features::pipeline::jobs::lookbook::batch::listing;
use crate::features::pipeline::jobs::lookbook::batch::name_key;
use crate::features::pipeline::models::PipelineIssue;
use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use serde::Deserialize;
use serde::Serialize;
use serde_json::Value;
use std::collections::HashSet;
use uuid::Uuid;

pub const MIN_WORDS: usize = 50;
pub const MAX_WORDS: usize = 100;
const PROMPTS: &str = include_str!("description.md");
const REFINE_MARKER: &str = "<!-- refine -->";
const RULES_MARKER: &str = "<!-- rules -->";
const FEEDBACK_TITLE: &str = "## Problems found in the previous attempt (fix them)";
const ID_PREFIX: &str = "lb";
const ID_DIGITS: usize = 10;
const MAX_NEW_ENTRIES: usize = 10;
const MAX_VARIANTS: usize = 4;
pub const BASE_VARIANT: &str = "base";
const BASE_NAME: &str = "Base";
const VARIANT_PREFIX: &str = "v-";

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct DescriptionReference {
    pub created: Vec<String>,
    pub updated: Vec<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct Reply {
    entries: Vec<Proposal>,
    updates: Vec<Update>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Proposal {
    kind: LookbookKind,
    name: String,
    kb_id: Option<String>,
    description: String,
    variants: Vec<VariantDraft>,
    chapters: Vec<Value>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Update {
    id: String,
    description: String,
    variants: Vec<VariantDraft>,
    chapters: Vec<Value>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
struct VariantDraft {
    name: String,
    description: String,
}

pub struct PromptInput<'a> {
    pub batch: &'a Batch,
    pub kinds: &'a [LookbookKind],
    pub feedback: &'a [PipelineIssue],
    pub entries: Vec<&'a LookbookEntry>,
}

impl DescriptionReference {
    pub fn touched(&self) -> impl Iterator<Item = &String> {
        self.created.iter().chain(&self.updated)
    }

    pub fn contains(&self, id: &str) -> bool {
        self.touched().any(|known| known == id)
    }

    pub fn is_empty(&self) -> bool {
        self.created.is_empty() && self.updated.is_empty()
    }

    pub fn merge(&mut self, other: DescriptionReference) {
        for id in other.created {
            if !self.created.contains(&id) {
                self.created.push(id);
            }
        }
        for id in other.updated {
            self.touch(&id);
        }
    }

    pub fn retain_in(&mut self, book: &LookbookBook) {
        self.created.retain(|id| has_entry(book, id));
        self.updated.retain(|id| has_entry(book, id));
    }

    pub fn touch(&mut self, id: &str) {
        if !self.contains(id) {
            self.updated.push(id.to_string());
        }
    }
}

impl Reply {
    pub fn keep_kinds(&mut self, book: &LookbookBook, kinds: &[LookbookKind]) {
        self.entries
            .retain(|proposal| kinds.contains(&proposal.kind));
        self.updates
            .retain(|update| is_wanted(book, &update.id, kinds));
    }

    pub fn only_updates_of(self, targets: &[String]) -> Reply {
        Reply {
            entries: Vec::new(),
            updates: self
                .updates
                .into_iter()
                .filter(|update| targets.contains(&update.id))
                .collect(),
        }
    }
}

pub fn create_prompt(input: &PromptInput) -> String {
    fill_prompt(prompt_section(false), input)
}

pub fn refine_prompt(input: &PromptInput) -> String {
    fill_prompt(prompt_section(true), input)
}

pub fn is_wanted(book: &LookbookBook, id: &str, kinds: &[LookbookKind]) -> bool {
    book.entries
        .iter()
        .any(|entry| entry.id == id && kinds.contains(&entry.kind))
}

pub fn apply_reply(
    book: &mut LookbookBook,
    batch: &Batch,
    reply: Reply,
    replace: bool,
) -> DescriptionReference {
    let kb_ids = batch.kb_ids();
    let mut reference = DescriptionReference::default();
    for update in reply.updates {
        apply_update(book, batch, update, replace, &mut reference);
    }
    for proposal in reply.entries {
        apply_proposal(book, batch, &kb_ids, proposal, &mut reference);
    }
    reference
}

fn prompt_section(refine: bool) -> String {
    let (sections, rules) = PROMPTS.split_once(RULES_MARKER).unwrap_or((PROMPTS, ""));
    let (create, redo) = sections.split_once(REFINE_MARKER).unwrap_or((sections, ""));
    let section = if refine { redo } else { create };
    section.replace("{{RULES}}", rules.trim())
}

fn fill_prompt(section: String, input: &PromptInput) -> String {
    section
        .replace("{{MAX}}", &MAX_NEW_ENTRIES.to_string())
        .replace("{{MAX_VARIANTS}}", &MAX_VARIANTS.to_string())
        .replace("{{MIN_WORDS}}", &MIN_WORDS.to_string())
        .replace("{{MAX_WORDS}}", &MAX_WORDS.to_string())
        .replace("{{KINDS}}", &kind_choices(input.kinds))
        .replace("{{WORLD}}", &input.batch.world)
        .replace("{{FEEDBACK}}", &feedback_text(input.feedback))
        .replace("{{CHAPTERS}}", &input.batch.listing())
        .replace("{{KNOWLEDGE}}", &input.batch.knowledge_lines())
        .replace("{{EXISTING}}", &input.batch.entry_lines(&input.entries))
}

fn kind_choices(kinds: &[LookbookKind]) -> String {
    kinds
        .iter()
        .map(|kind| kind_name(*kind))
        .collect::<Vec<_>>()
        .join("|")
}

fn feedback_text(feedback: &[PipelineIssue]) -> String {
    if feedback.is_empty() {
        return String::new();
    }
    let lines: Vec<String> = feedback.iter().map(issue_line).collect();
    format!("{FEEDBACK_TITLE}\n{}\n", listing(lines))
}

fn issue_line(issue: &PipelineIssue) -> String {
    match &issue.target {
        Some(target) => format!("- [{target}] {}", issue.message),
        None => format!("- {}", issue.message),
    }
}

fn has_entry(book: &LookbookBook, id: &str) -> bool {
    book.entries.iter().any(|entry| entry.id == id)
}

fn position_of(book: &LookbookBook, id: &str) -> Option<usize> {
    book.entries.iter().position(|entry| entry.id == id)
}

fn apply_update(
    book: &mut LookbookBook,
    batch: &Batch,
    update: Update,
    replace: bool,
    reference: &mut DescriptionReference,
) {
    let chapters = batch.resolve(&update.chapters);
    let Some(position) = position_of(book, &update.id) else {
        return;
    };
    let varied = set_variants(book, position, update.variants, replace);
    let entry = &mut book.entries[position];
    let revised = revise(entry, update.description);
    let joined = join_chapters(entry, chapters);
    if revised || joined || varied {
        reference.touch(&entry.id);
    }
}

fn apply_proposal(
    book: &mut LookbookBook,
    batch: &Batch,
    kb_ids: &HashSet<&str>,
    mut proposal: Proposal,
    reference: &mut DescriptionReference,
) {
    let key = name_key(&proposal.name);
    if key.is_empty() {
        return;
    }
    let resolved = batch.resolve(&proposal.chapters);
    let chapters = if resolved.is_empty() {
        batch.ids()
    } else {
        resolved
    };
    let variants = std::mem::take(&mut proposal.variants);
    if let Some(position) = book
        .entries
        .iter()
        .position(|entry| name_key(&entry.name) == key)
    {
        let varied = set_variants(book, position, variants, false);
        let entry = &mut book.entries[position];
        if join_chapters(entry, chapters) || varied {
            reference.touch(&entry.id);
        }
        return;
    }
    if proposal.description.trim().is_empty() || reference.created.len() >= MAX_NEW_ENTRIES {
        return;
    }
    let entry = new_entry(proposal, kb_ids, chapters);
    reference.created.push(entry.id.clone());
    book.entries.push(entry);
    set_variants(book, book.entries.len() - 1, variants, false);
}

fn set_variants(
    book: &mut LookbookBook,
    position: usize,
    drafts: Vec<VariantDraft>,
    replace: bool,
) -> bool {
    let entry = &mut book.entries[position];
    if entry.kind == LookbookKind::Artifact || drafts.iter().all(is_blank_draft) {
        return false;
    }
    let before = entry.variants.len();
    if replace {
        entry.variants.retain(is_kept_variant);
    }
    let removed = entry.variants.len() != before;
    let filled = fill_descriptions(entry, &drafts);
    let fresh = fresh_drafts(entry, drafts);
    let added = !fresh.is_empty();
    for draft in &fresh {
        let variant = drafted_variant(book, draft);
        book.entries[position].variants.push(variant);
    }
    removed || filled || added
}

fn is_blank_draft(draft: &VariantDraft) -> bool {
    draft.name.trim().is_empty()
}

fn is_kept_variant(variant: &LookbookVariant) -> bool {
    variant.base || variant.has_version()
}

fn fill_descriptions(entry: &mut LookbookEntry, drafts: &[VariantDraft]) -> bool {
    let mut filled = false;
    for variant in entry.variants.iter_mut().filter(|variant| !variant.base) {
        let key = name_key(&variant.name);
        let draft = drafts.iter().find(|draft| name_key(&draft.name) == key);
        if let Some(draft) = draft.filter(|_| variant.description.trim().is_empty()) {
            variant.description = draft.description.trim().to_string();
            filled |= !variant.description.is_empty();
        }
    }
    filled
}

fn fresh_drafts(entry: &LookbookEntry, drafts: Vec<VariantDraft>) -> Vec<VariantDraft> {
    let mut known: HashSet<String> = entry
        .variants
        .iter()
        .map(|variant| name_key(&variant.name))
        .collect();
    drafts
        .into_iter()
        .filter(|draft| {
            let key = name_key(&draft.name);
            !key.is_empty() && known.insert(key)
        })
        .take(MAX_VARIANTS)
        .collect()
}

fn drafted_variant(book: &mut LookbookBook, draft: &VariantDraft) -> LookbookVariant {
    book.seq += 1;
    LookbookVariant {
        id: format!("{VARIANT_PREFIX}{}", book.seq),
        name: draft.name.trim().to_string(),
        description: draft.description.trim().to_string(),
        ..LookbookVariant::default()
    }
}

fn revise(entry: &mut LookbookEntry, description: String) -> bool {
    let changed = !description.trim().is_empty() && description != entry.description;
    if changed {
        entry.description = description;
    }
    changed
}

fn join_chapters(entry: &mut LookbookEntry, chapters: Vec<String>) -> bool {
    let before = entry.chapters.len();
    for id in chapters {
        if !entry.chapters.contains(&id) {
            entry.chapters.push(id);
        }
    }
    entry.chapters.len() > before
}

fn new_entry(proposal: Proposal, kb_ids: &HashSet<&str>, chapters: Vec<String>) -> LookbookEntry {
    LookbookEntry {
        id: new_entry_id(),
        kind: proposal.kind,
        kb_id: proposal.kb_id.filter(|id| kb_ids.contains(id.as_str())),
        name: proposal.name.trim().to_string(),
        group_id: None,
        description: proposal.description,
        variants: vec![blank_base()],
        chapters,
    }
}

fn new_entry_id() -> String {
    let simple = Uuid::new_v4().simple().to_string();
    format!("{ID_PREFIX}{}", &simple[..ID_DIGITS])
}

pub fn blank_base() -> LookbookVariant {
    LookbookVariant {
        id: BASE_VARIANT.to_string(),
        name: BASE_NAME.to_string(),
        base: true,
        ..LookbookVariant::default()
    }
}
