use crate::features::novel::knowledge::models::KnowledgeItem;
use crate::features::novel::knowledge::models::WireKnowledge;
use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use crate::features::preproduction::lookbook::service::LookbookWorkspace;
use crate::features::project::models::ProjectSummary;
use crate::features::workflow::agent::ask_json;
use crate::features::workflow::models::TaskPlan;
use crate::features::workflow::models::TaskScope;
use crate::features::workflow::models::WorkflowChapter;
use crate::features::workflow::scheduler::PlanContext;
use crate::features::workflow::scheduler::SERIAL_CONCURRENCY;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepFailure;
use crate::features::workflow::scheduler::StepOutput;
use crate::features::workflow::scheduler::StepRunner;
use crate::features::workflow::source::ChapterSource;
use crate::features::workflow::source::chapter_source;
use crate::features::workflow::source::knowledge_of;
use crate::features::workflow::source::project_of;
use crate::features::workflow::steps::failure;
use crate::features::workflow::steps::feedback_targets;
use crate::features::workflow::steps::feedback_text;
use crate::features::workflow::steps::lookbook::REF_PREFIX;
use crate::features::workflow::steps::lookbook::VariantDraft;
use crate::features::workflow::steps::lookbook::blank_base;
use crate::features::workflow::steps::lookbook::drafted_variant;
use crate::features::workflow::steps::lookbook::entry_line;
use crate::features::workflow::steps::lookbook::knowledge_lines;
use crate::features::workflow::steps::lookbook::listing;
use crate::features::workflow::steps::lookbook::name_key;
use crate::features::workflow::steps::lookbook::resolved_style_of;
use crate::features::workflow::steps::lookbook::workspace_of;
use crate::features::workflow::steps::sources;
use serde::Deserialize;
use serde::Serialize;
use serde_json::Value;
use std::collections::HashSet;
use uuid::Uuid;

pub const DESCRIPTION_BATCH: usize = 5;
pub const MIN_WORDS: usize = 50;
pub const MAX_WORDS: usize = 100;
const PURPOSE: &str = "workflow lookbook description";
const EMPTY_SOURCE: &str = "các chương nguồn không có nội dung";
const PROMPTS: &str = include_str!("../../prompts/lookbook-description.md");
const REFINE_MARKER: &str = "<!-- refine -->";
const RULES_MARKER: &str = "<!-- rules -->";
const ID_PREFIX: &str = "wf";
const ID_DIGITS: usize = 10;
const MAX_NEW_ENTRIES: usize = 10;
const MAX_VARIANTS: usize = 4;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct DescriptionReference {
    pub created: Vec<String>,
    pub updated: Vec<String>,
}

impl DescriptionReference {
    fn touch(&mut self, id: &str) {
        if !self
            .created
            .iter()
            .chain(&self.updated)
            .any(|known| known == id)
        {
            self.updated.push(id.to_string());
        }
    }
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

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Reply {
    entries: Vec<Proposal>,
    updates: Vec<Update>,
}

pub struct BatchChapter {
    pub chapter: WorkflowChapter,
    pub source: ChapterSource,
}

pub struct Batch {
    pub chapters: Vec<BatchChapter>,
    pub knowledge: WireKnowledge,
    pub world: String,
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
            .map(|item| {
                format!(
                    "### Ch.{}: {}\n\n{}\n",
                    item.chapter.seq,
                    item.source.title,
                    item.source.text()
                )
            })
            .collect::<Vec<_>>()
            .join("\n")
    }

    fn ids(&self) -> Vec<String> {
        self.chapters
            .iter()
            .map(|item| item.chapter.id.clone())
            .collect()
    }

    fn resolve(&self, numbers: &[Value]) -> Vec<String> {
        numbers
            .iter()
            .filter_map(seq_of)
            .filter_map(|seq| self.chapters.iter().find(|item| item.chapter.seq == seq))
            .map(|item| item.chapter.id.clone())
            .collect()
    }
}

pub struct DescriptionStep;

impl StepRunner for DescriptionStep {
    fn plan(&self, ctx: &PlanContext) -> Result<Vec<TaskPlan>, StepFailure> {
        let mut chapters = ctx.chapters.to_vec();
        chapters.sort_by_key(|chapter| chapter.seq);
        Ok(chapters.chunks(DESCRIPTION_BATCH).map(batch_plan).collect())
    }

    fn concurrency(&self, _parallel: usize) -> usize {
        SERIAL_CONCURRENCY
    }

    fn run(&self, ctx: &StepContext) -> Result<StepOutput, StepFailure> {
        let batch = load_batch(ctx)?;
        let workspace = workspace_of(ctx.host).map_err(failure)?;
        let book = workspace
            .get(ctx.job.project_id)
            .map_err(failure)?
            .unwrap_or_default();
        let previous = previous_reference(ctx);
        let targets = refine_targets(ctx, &book, &previous);
        ctx.reporter.progress(10, "Viết mô tả lookbook");
        let (reference, summary) = if targets.is_empty() {
            create(ctx, &workspace, &batch, &book)?
        } else {
            refine(ctx, &workspace, &batch, &book, targets, previous)?
        };
        ctx.host.lookbook_changed(ctx.job.project_id);
        Ok(StepOutput {
            summary,
            reference: serde_json::to_value(reference).map_err(failure)?,
        })
    }
}

pub fn load_batch(ctx: &StepContext) -> Result<Batch, StepFailure> {
    let sources = sources(ctx)?;
    let project = project_of(&sources, ctx.job.project_id).map_err(failure)?;
    let mut chapters = Vec::new();
    for chapter in &ctx.job.chapters {
        let source = chapter_source(&sources, &project, &chapter.id).map_err(failure)?;
        if !source.paragraphs.is_empty() {
            chapters.push(BatchChapter {
                chapter: chapter.clone(),
                source,
            });
        }
    }
    if chapters.is_empty() {
        return Err(StepFailure::skipped(EMPTY_SOURCE));
    }
    let knowledge = knowledge_of(&sources, &project).map_err(failure)?;
    Ok(Batch {
        chapters,
        knowledge,
        world: world_of(ctx, &project)?,
    })
}

fn world_of(ctx: &StepContext, project: &ProjectSummary) -> Result<String, StepFailure> {
    let style = resolved_style_of(ctx)?;
    let mut lines = vec![format!("- Project: {}", project.name.trim())];
    if !project.description.trim().is_empty() {
        lines.push(format!("- About: {}", project.description.trim()));
    }
    lines.push(format!("- Art style: {}", style.text));
    Ok(lines.join("\n"))
}

fn kind_choices(kinds: &[LookbookKind]) -> String {
    kinds
        .iter()
        .map(|kind| kind_name(*kind))
        .collect::<Vec<_>>()
        .join("|")
}

fn kind_name(kind: LookbookKind) -> &'static str {
    match kind {
        LookbookKind::Character => "character",
        LookbookKind::Location => "location",
        LookbookKind::Artifact => "artifact",
    }
}

fn batch_plan(batch: &[WorkflowChapter]) -> TaskPlan {
    let first = &batch[0];
    let last = &batch[batch.len() - 1];
    let label = if first.seq == last.seq {
        format!("Ch.{}", first.seq)
    } else {
        format!("Ch.{}–{}", first.seq, last.seq)
    };
    TaskPlan {
        id: first.id.clone(),
        label,
        scope: TaskScope {
            chapter_ids: batch.iter().map(|chapter| chapter.id.clone()).collect(),
            entry_id: None,
            variant_ids: Vec::new(),
        },
    }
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

fn previous_reference(ctx: &StepContext) -> DescriptionReference {
    ctx.job
        .output
        .as_ref()
        .and_then(|output| output.get("reference"))
        .and_then(|reference| serde_json::from_value(reference.clone()).ok())
        .unwrap_or_default()
}

fn has_entry(book: &LookbookBook, id: &str) -> bool {
    book.entries.iter().any(|entry| entry.id == id)
}

fn existing_ids(book: &LookbookBook, ids: Vec<String>) -> Vec<String> {
    ids.into_iter().filter(|id| has_entry(book, id)).collect()
}

fn refine_targets(
    ctx: &StepContext,
    book: &LookbookBook,
    previous: &DescriptionReference,
) -> Vec<String> {
    let feedback = &ctx.job.feedback;
    let kinds = &ctx.job.lookbook_kinds;
    let marked: Vec<String> = feedback_targets(feedback, REF_PREFIX)
        .into_iter()
        .filter(|id| is_wanted(book, id, kinds))
        .collect();
    if !marked.is_empty() || feedback.is_empty() {
        return marked;
    }
    previous
        .created
        .iter()
        .chain(&previous.updated)
        .filter(|id| is_wanted(book, id, kinds))
        .cloned()
        .collect()
}

fn is_wanted(book: &LookbookBook, id: &str, kinds: &[LookbookKind]) -> bool {
    book.entries
        .iter()
        .any(|entry| entry.id == id && kinds.contains(&entry.kind))
}

fn prompt_section(refine: bool) -> String {
    let (sections, rules) = PROMPTS.split_once(RULES_MARKER).unwrap_or((PROMPTS, ""));
    let (create, redo) = sections.split_once(REFINE_MARKER).unwrap_or((sections, ""));
    let section = if refine { redo } else { create };
    section.replace("{{RULES}}", rules.trim())
}

fn fill_prompt(ctx: &StepContext, batch: &Batch, refine: bool, existing: Vec<String>) -> String {
    prompt_section(refine)
        .replace("{{MAX}}", &MAX_NEW_ENTRIES.to_string())
        .replace("{{MAX_VARIANTS}}", &MAX_VARIANTS.to_string())
        .replace("{{MIN_WORDS}}", &MIN_WORDS.to_string())
        .replace("{{MAX_WORDS}}", &MAX_WORDS.to_string())
        .replace("{{KINDS}}", &kind_choices(&ctx.job.lookbook_kinds))
        .replace("{{WORLD}}", &batch.world)
        .replace("{{FEEDBACK}}", &feedback_text(&ctx.job.feedback))
        .replace("{{CHAPTERS}}", &batch.listing())
        .replace(
            "{{KNOWLEDGE}}",
            &knowledge_lines(&batch.knowledge, &batch.text()),
        )
        .replace("{{EXISTING}}", &listing(existing))
}

fn create(
    ctx: &StepContext,
    workspace: &LookbookWorkspace,
    batch: &Batch,
    book: &LookbookBook,
) -> Result<(DescriptionReference, String), StepFailure> {
    let kinds = &ctx.job.lookbook_kinds;
    let existing = book
        .entries
        .iter()
        .filter(|entry| kinds.contains(&entry.kind))
        .map(|entry| entry_line(entry, &ctx.job.run_chapters))
        .collect();
    let prompt = fill_prompt(ctx, batch, false, existing);
    let mut reply: Reply = ask_json(ctx, PURPOSE, &prompt)?;
    ctx.check_cancel()?;
    reply
        .entries
        .retain(|proposal| kinds.contains(&proposal.kind));
    let reference = workspace
        .update(ctx.job.project_id, |book| {
            reply
                .updates
                .retain(|update| is_wanted(book, &update.id, kinds));
            Ok(apply_reply(book, batch, reply, false))
        })
        .map_err(failure)?;
    let summary = format!(
        "Lookbook {}: +{} mục mới, cập nhật {} mục",
        ctx.job.task.label,
        reference.created.len(),
        reference.updated.len()
    );
    Ok((reference, summary))
}

fn refine(
    ctx: &StepContext,
    workspace: &LookbookWorkspace,
    batch: &Batch,
    book: &LookbookBook,
    targets: Vec<String>,
    previous: DescriptionReference,
) -> Result<(DescriptionReference, String), StepFailure> {
    let chosen: Vec<&LookbookEntry> = book
        .entries
        .iter()
        .filter(|entry| targets.contains(&entry.id))
        .collect();
    let lines = chosen
        .iter()
        .map(|entry| entry_line(entry, &ctx.job.run_chapters))
        .collect();
    let prompt = fill_prompt(ctx, batch, true, lines);
    let reply: Reply = ask_json(ctx, PURPOSE, &prompt)?;
    ctx.check_cancel()?;
    let revision = Reply {
        entries: Vec::new(),
        updates: reply
            .updates
            .into_iter()
            .filter(|update| targets.contains(&update.id))
            .collect(),
    };
    let reference = workspace
        .update(ctx.job.project_id, |book| {
            apply_reply(book, batch, revision, true);
            Ok(refined_reference(book, &targets, previous))
        })
        .map_err(failure)?;
    let summary = format!(
        "Lookbook {}: viết lại {} mục",
        ctx.job.task.label,
        targets.len()
    );
    Ok((reference, summary))
}

fn refined_reference(
    book: &LookbookBook,
    targets: &[String],
    previous: DescriptionReference,
) -> DescriptionReference {
    let created = existing_ids(book, previous.created);
    let mut reference = DescriptionReference {
        created,
        updated: Vec::new(),
    };
    let touched = previous.updated.into_iter().chain(targets.iter().cloned());
    for id in existing_ids(book, touched.collect()) {
        reference.touch(&id);
    }
    reference
}

fn apply_reply(
    book: &mut LookbookBook,
    batch: &Batch,
    reply: Reply,
    replace: bool,
) -> DescriptionReference {
    let kb_ids = kb_ids(&batch.knowledge);
    let mut reference = DescriptionReference::default();
    for update in reply.updates {
        apply_update(book, batch, update, replace, &mut reference);
    }
    for proposal in reply.entries {
        apply_proposal(book, batch, &kb_ids, proposal, &mut reference);
    }
    reference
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

fn position_of(book: &LookbookBook, id: &str) -> Option<usize> {
    book.entries.iter().position(|entry| entry.id == id)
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

fn is_kept_variant(variant: &LookbookVariant) -> bool {
    variant.base || variant.has_version()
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

fn new_entry_id() -> String {
    let simple = Uuid::new_v4().simple().to_string();
    format!("{ID_PREFIX}{}", &simple[..ID_DIGITS])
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

fn kb_ids(knowledge: &WireKnowledge) -> HashSet<&str> {
    knowledge
        .items
        .iter()
        .filter_map(|item| match item {
            KnowledgeItem::Entity(entity) => Some(entity.id.as_str()),
            KnowledgeItem::Fact(_) => None,
        })
        .collect()
}
