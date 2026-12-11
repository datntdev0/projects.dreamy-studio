use crate::features::novel::knowledge::models::KnowledgeItem;
use crate::features::novel::knowledge::models::WireKnowledge;
use crate::features::pipeline::jobs::image::ImageEngine;
use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookGenerateRequest;
use crate::features::preproduction::lookbook::models::LookbookImage;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use crate::features::preproduction::lookbook::models::LookbookVersion;
use crate::features::preproduction::lookbook::service::LookbookWorkspace;
use crate::features::settings::prompts::styles::project_art_style;
use crate::features::workflow::agent::ask_json;
use crate::features::workflow::models::LogLevel;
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
use crate::features::workflow::steps::sources;
use serde::Deserialize;
use serde::Serialize;
use std::collections::HashSet;
use std::fmt::Display;
use uuid::Uuid;

pub const BASE_VARIANT: &str = "base";
const PURPOSE: &str = "workflow lookbook";
const EMPTY_SOURCE: &str = "chương nguồn không có nội dung";
const PROMPTS: &str = include_str!("../prompts/lookbook.md");
const REFINE_MARKER: &str = "<!-- refine -->";
const ID_PREFIX: &str = "wf";
const ID_DIGITS: usize = 10;
const MAX_NEW_ENTRIES: usize = 6;
const MAX_KNOWLEDGE_LINES: usize = 60;
const KNOWLEDGE_TYPES: [&str; 4] = ["character", "persona", "location", "artifact"];
const NOTHING: &str = "(none)";
const CHARACTER_LAYOUT: &str = "full-body character reference sheet, front view and three-quarter view, plain light background, no text";
const LOCATION_LAYOUT: &str = "establishing wide shot, no people, no text";
const ARTIFACT_LAYOUT: &str = "isolated object on plain background, no text";

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct LookbookReference {
    pub created: Vec<String>,
    pub rendered: Vec<String>,
    pub failed: Vec<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Proposal {
    kind: LookbookKind,
    name: String,
    kb_id: Option<String>,
    description: String,
    prompt: String,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Refinement {
    id: String,
    description: String,
    prompt: String,
}

#[derive(Debug, Deserialize)]
struct Listed<T> {
    #[serde(default)]
    entries: Vec<T>,
}

pub struct Material {
    pub chapter: ChapterSource,
    pub knowledge: WireKnowledge,
}

struct RenderOutcome {
    rendered: Vec<String>,
    failed: Vec<String>,
}

struct Studio<'a, 'b> {
    ctx: &'a StepContext<'b>,
    workspace: LookbookWorkspace,
    book: LookbookBook,
    style: String,
}

pub struct LookbookStep;

impl StepRunner for LookbookStep {
    fn concurrency(&self, _parallel: usize) -> usize {
        SERIAL_CONCURRENCY
    }

    fn run(&self, ctx: &StepContext) -> Result<StepOutput, StepFailure> {
        let material = load_material(ctx)?;
        let mut studio = Studio::open(ctx)?;
        let previous = previous_reference(ctx);
        let targets = studio.targets(&previous);
        let (reference, summary) = if targets.is_empty() {
            studio.create(&material)?
        } else {
            studio.redo(&material, targets, previous)?
        };
        Ok(StepOutput {
            summary,
            reference: serde_json::to_value(reference).map_err(failure)?,
        })
    }
}

pub fn load_material(ctx: &StepContext) -> Result<Material, StepFailure> {
    let sources = sources(ctx)?;
    let project = project_of(&sources, ctx.job.project_id).map_err(failure)?;
    let chapter = chapter_source(&sources, &project, &ctx.job.chapter().id).map_err(failure)?;
    if chapter.paragraphs.is_empty() {
        return Err(StepFailure::skipped(EMPTY_SOURCE));
    }
    let knowledge = knowledge_of(&sources, &project).map_err(failure)?;
    Ok(Material { chapter, knowledge })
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

pub fn kind_label(kind: LookbookKind) -> &'static str {
    match kind {
        LookbookKind::Character => "character",
        LookbookKind::Location => "location",
        LookbookKind::Artifact => "artifact",
    }
}

pub fn entry_line(entry: &LookbookEntry) -> String {
    format!(
        "- {} | {} | {} | {}",
        entry.id,
        kind_label(entry.kind),
        entry.name,
        entry.description
    )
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

pub fn unrendered_entries(book: &LookbookBook) -> Vec<String> {
    book.entries
        .iter()
        .filter(|entry| entry.id.starts_with(ID_PREFIX))
        .filter(|entry| !entry.variants.iter().any(LookbookVariant::has_version))
        .map(|entry| entry.id.clone())
        .collect()
}

pub fn art_style_of(ctx: &StepContext) -> Result<String, StepFailure> {
    let projects = ctx.host.projects().map_err(failure)?;
    project_art_style(projects, ctx.job.project_id)
        .map(|style| style.prompt())
        .map_err(failure)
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

fn previous_reference(ctx: &StepContext) -> LookbookReference {
    ctx.job
        .output
        .as_ref()
        .and_then(|output| output.get("reference"))
        .and_then(|reference| serde_json::from_value(reference.clone()).ok())
        .unwrap_or_default()
}

fn prompt_section(refine: bool) -> &'static str {
    let (create, redo) = PROMPTS.split_once(REFINE_MARKER).unwrap_or((PROMPTS, ""));
    if refine { redo } else { create }
}

fn fill_prompt(
    ctx: &StepContext,
    material: &Material,
    refine: bool,
    existing: Vec<String>,
) -> String {
    prompt_section(refine)
        .replace("{{MAX}}", &MAX_NEW_ENTRIES.to_string())
        .replace("{{FEEDBACK}}", &feedback_text(&ctx.job.feedback))
        .replace("{{TITLE}}", &material.chapter.title)
        .replace("{{CHAPTER}}", &material.chapter.text())
        .replace(
            "{{KNOWLEDGE}}",
            &knowledge_lines(&material.knowledge, &material.chapter.text()),
        )
        .replace("{{EXISTING}}", &listing(existing))
}

fn new_entry_id() -> String {
    let simple = Uuid::new_v4().simple().to_string();
    format!("{ID_PREFIX}{}", &simple[..ID_DIGITS])
}

fn new_entry(proposal: Proposal, kb_ids: &HashSet<&str>) -> LookbookEntry {
    LookbookEntry {
        id: new_entry_id(),
        kind: proposal.kind,
        kb_id: proposal.kb_id.filter(|id| kb_ids.contains(id.as_str())),
        name: proposal.name.trim().to_string(),
        group_id: None,
        description: proposal.description,
        variants: vec![LookbookVariant {
            id: BASE_VARIANT.to_string(),
            name: "Base".to_string(),
            base: true,
            prompt: proposal.prompt,
            active: None,
            versions: Vec::new(),
        }],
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

fn base_position(entry: &mut LookbookEntry) -> usize {
    if let Some(position) = entry.variants.iter().position(|variant| variant.base) {
        return position;
    }
    entry.variants.push(LookbookVariant {
        id: BASE_VARIANT.to_string(),
        name: "Base".to_string(),
        base: true,
        ..LookbookVariant::default()
    });
    entry.variants.len() - 1
}

fn layout_of(kind: LookbookKind) -> &'static str {
    match kind {
        LookbookKind::Character => CHARACTER_LAYOUT,
        LookbookKind::Location => LOCATION_LAYOUT,
        LookbookKind::Artifact => ARTIFACT_LAYOUT,
    }
}

fn render_prompt(style: &str, entry: &LookbookEntry, variant: &LookbookVariant) -> String {
    let subject = if variant.prompt.trim().is_empty() {
        &entry.description
    } else {
        &variant.prompt
    };
    format!("{style}. {subject}. {}", layout_of(entry.kind))
}

fn attach_image(variant: &mut LookbookVariant, image: LookbookImage) {
    let no = variant
        .versions
        .iter()
        .map(|version| version.no)
        .max()
        .unwrap_or(0)
        + 1;
    variant.versions.push(LookbookVersion {
        no,
        path: image.path,
        at: image.at,
        source: image.source,
    });
    variant.active = Some(no);
}

fn kind_counts(entries: &[&LookbookEntry]) -> String {
    let counts = [
        (LookbookKind::Character, "nhân vật"),
        (LookbookKind::Location, "bối cảnh"),
        (LookbookKind::Artifact, "vật phẩm"),
    ];
    counts
        .iter()
        .map(|(kind, label)| {
            (
                entries.iter().filter(|entry| entry.kind == *kind).count(),
                label,
            )
        })
        .filter(|(count, _)| *count > 0)
        .map(|(count, label)| format!("{count} {label}"))
        .collect::<Vec<_>>()
        .join(", ")
}

impl<'a, 'b> Studio<'a, 'b> {
    fn open(ctx: &'a StepContext<'b>) -> Result<Self, StepFailure> {
        let workspace = LookbookWorkspace::new(ctx.host.projects().map_err(failure)?);
        let book = workspace
            .get(ctx.job.project_id)
            .map_err(failure)?
            .unwrap_or_else(|| LookbookBook {
                engine: ImageEngine::Codex,
                ..LookbookBook::default()
            });
        Ok(Self {
            ctx,
            workspace,
            book,
            style: art_style_of(ctx)?,
        })
    }

    fn save(&self) -> Result<(), StepFailure> {
        self.workspace
            .save(self.ctx.job.project_id, self.book.clone())
            .map_err(failure)
    }

    fn has_entry(&self, id: &str) -> bool {
        self.book.entries.iter().any(|entry| entry.id == id)
    }

    fn targets(&self, previous: &LookbookReference) -> Vec<String> {
        let feedback = &self.ctx.job.feedback;
        let marked = feedback_targets(feedback, "ref:");
        let marked: Vec<String> = marked.into_iter().filter(|id| self.has_entry(id)).collect();
        if !marked.is_empty() || feedback.is_empty() {
            return marked;
        }
        previous
            .created
            .iter()
            .filter(|id| self.has_entry(id))
            .cloned()
            .collect()
    }

    fn create(&mut self, material: &Material) -> Result<(LookbookReference, String), StepFailure> {
        let existing = self.book.entries.iter().map(entry_line).collect();
        let prompt = fill_prompt(self.ctx, material, false, existing);
        let proposals: Listed<Proposal> = ask_json(self.ctx, PURPOSE, &prompt)?;
        let mut created = unrendered_entries(&self.book);
        created.extend(self.add_entries(proposals.entries, &kb_ids(&material.knowledge)));
        if created.is_empty() {
            return Ok((
                LookbookReference::default(),
                "Lookbook không có mục mới".to_string(),
            ));
        }
        self.save()?;
        let reference = self.render_listed(created.clone(), created)?;
        let entries: Vec<&LookbookEntry> = self
            .book
            .entries
            .iter()
            .filter(|entry| reference.created.contains(&entry.id))
            .collect();
        let summary = format!(
            "Lookbook +{} mục ({})",
            entries.len(),
            kind_counts(&entries)
        );
        Ok((reference, summary))
    }

    fn redo(
        &mut self,
        material: &Material,
        targets: Vec<String>,
        previous: LookbookReference,
    ) -> Result<(LookbookReference, String), StepFailure> {
        let chosen: Vec<&LookbookEntry> = self
            .book
            .entries
            .iter()
            .filter(|entry| targets.contains(&entry.id))
            .collect();
        let mut prompt = fill_prompt(
            self.ctx,
            material,
            true,
            chosen.iter().map(|entry| entry_line(entry)).collect(),
        );
        prompt = prompt.replace("{{PROMPTS}}", &prompt_lines(&chosen));
        let refinements: Listed<Refinement> = ask_json(self.ctx, PURPOSE, &prompt)?;
        self.apply_refinements(refinements.entries, &targets);
        self.save()?;
        let created = previous
            .created
            .into_iter()
            .filter(|id| self.has_entry(id))
            .collect();
        let summary = format!("Lookbook vẽ lại {} mục", targets.len());
        Ok((self.render_listed(created, targets)?, summary))
    }

    fn add_entries(&mut self, proposals: Vec<Proposal>, kb_ids: &HashSet<&str>) -> Vec<String> {
        let mut created = Vec::new();
        for proposal in proposals {
            if created.len() >= MAX_NEW_ENTRIES || !self.is_acceptable(&proposal) {
                continue;
            }
            let entry = new_entry(proposal, kb_ids);
            created.push(entry.id.clone());
            self.book.entries.push(entry);
        }
        created
    }

    fn is_acceptable(&self, proposal: &Proposal) -> bool {
        let key = name_key(&proposal.name);
        !key.is_empty()
            && !proposal.prompt.trim().is_empty()
            && !self
                .book
                .entries
                .iter()
                .any(|entry| name_key(&entry.name) == key)
    }

    fn apply_refinements(&mut self, refinements: Vec<Refinement>, targets: &[String]) {
        for refinement in refinements {
            let Some(entry) = self
                .book
                .entries
                .iter_mut()
                .filter(|entry| targets.contains(&entry.id))
                .find(|entry| entry.id == refinement.id)
            else {
                continue;
            };
            if !refinement.description.trim().is_empty() {
                entry.description = refinement.description;
            }
            if !refinement.prompt.trim().is_empty() {
                let position = base_position(entry);
                entry.variants[position].prompt = refinement.prompt;
            }
        }
    }

    fn render_listed(
        &mut self,
        created: Vec<String>,
        to_render: Vec<String>,
    ) -> Result<LookbookReference, StepFailure> {
        let outcome = self.render_all(&to_render)?;
        if outcome.rendered.is_empty() {
            return Err(StepFailure::failed("không vẽ được ảnh lookbook nào"));
        }
        Ok(LookbookReference {
            created,
            rendered: outcome.rendered,
            failed: outcome.failed,
        })
    }

    fn render_all(&mut self, ids: &[String]) -> Result<RenderOutcome, StepFailure> {
        let mut outcome = RenderOutcome {
            rendered: Vec::new(),
            failed: Vec::new(),
        };
        for (index, id) in ids.iter().enumerate() {
            self.ctx.check_cancel()?;
            let percent = (index * 100 / ids.len().max(1)) as u8;
            self.ctx
                .reporter
                .progress(percent, &format!("Vẽ lookbook {}/{}", index + 1, ids.len()));
            if self.render_entry(id)? {
                outcome.rendered.push(id.clone());
            } else {
                outcome.failed.push(id.clone());
            }
        }
        Ok(outcome)
    }

    fn render_entry(&mut self, entry_id: &str) -> Result<bool, StepFailure> {
        let Some(request) = self.request_for(entry_id) else {
            return Ok(false);
        };
        match self.ctx.host.render_lookbook(request) {
            Ok(image) => {
                self.attach(entry_id, image);
                self.save()?;
                Ok(true)
            }
            Err(error) => {
                self.ctx.reporter.log(
                    LogLevel::Warn,
                    &format!("Không vẽ được ảnh lookbook {entry_id}: {}", error.detail),
                );
                Ok(false)
            }
        }
    }

    fn request_for(&mut self, entry_id: &str) -> Option<LookbookGenerateRequest> {
        let engine = self.book.engine;
        let entry = self
            .book
            .entries
            .iter_mut()
            .find(|entry| entry.id == entry_id)?;
        let position = base_position(entry);
        let variant = &entry.variants[position];
        Some(LookbookGenerateRequest {
            project_id: self.ctx.job.project_id,
            entry_id: entry_id.to_string(),
            variant_id: variant.id.clone(),
            engine,
            prompt: render_prompt(&self.style, entry, variant),
            reference_path: None,
        })
    }

    fn attach(&mut self, entry_id: &str, image: LookbookImage) {
        let Some(entry) = self
            .book
            .entries
            .iter_mut()
            .find(|entry| entry.id == entry_id)
        else {
            return;
        };
        let position = base_position(entry);
        attach_image(&mut entry.variants[position], image);
    }
}

fn prompt_lines(entries: &[&LookbookEntry]) -> String {
    listing(
        entries
            .iter()
            .map(|entry| {
                let prompt = entry
                    .variants
                    .iter()
                    .find(|variant| variant.base)
                    .map_or("", |variant| variant.prompt.as_str());
                format!("- {}: {prompt}", entry.id)
            })
            .collect(),
    )
}
