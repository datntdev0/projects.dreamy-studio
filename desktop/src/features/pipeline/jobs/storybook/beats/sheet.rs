use crate::features::pipeline::jobs::lookbook::batch::listing;
use crate::features::pipeline::models::PipelineIssue;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use crate::features::preproduction::lookbook::service::LookbookWorkspace;
use crate::features::preproduction::scripting::apply::script_unit;
use crate::features::preproduction::scripting::apply::stored_script;
use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::preproduction::scripting::models::ScriptUnit;
use crate::features::production::audiobook::rules::voiced_blocks;
use crate::features::production::storybook::files::StorybookFiles;
use crate::features::production::storybook::models::Beat;
use crate::features::production::storybook::timing::BlockTime;
use crate::features::production::storybook::timing::ChapterTiming;
use crate::features::production::storybook::timing::chapter_timing;
use crate::features::project::service::ProjectWorkspace;
use crate::mcp::sources::Sources;
use crate::mcp::sources::project_cast;
use std::collections::HashMap;
use std::path::PathBuf;

pub const MIN_BEAT_RATIO: f64 = 0.5;
pub const MAX_BEAT_RATIO: f64 = 1.5;
const PROMPT: &str = include_str!("prompt.md");
const FEEDBACK_TITLE: &str = "## Problems found in the previous attempt (fix them)";
const PREVIOUS_TITLE: &str = "## Previous beat sheet (keep what is right, fix the problems above)";
const NO_SCRIPT: &str = "the chapter has no voiced script";
const NO_AUDIO: &str = "the chapter has no complete audio yet";
const MS_PER_SECOND: f64 = 1000.0;
const VARIANT_TEXT_LIMIT: usize = 160;

pub type BlockIndex<'a> = HashMap<&'a str, &'a ScriptBlock>;

pub struct BeatSource {
    pub dir: PathBuf,
    pub unit: ScriptUnit,
    pub cast: Vec<CastMember>,
    pub timing: ChapterTiming,
    pub lookbook: Vec<LookbookEntry>,
    pub previous: Vec<Beat>,
}

pub struct SourceQuery<'a> {
    pub sources: &'a Sources,
    pub projects: ProjectWorkspace,
    pub project_id: i64,
    pub chapter_id: &'a str,
}

pub struct PromptInput<'a> {
    pub skill: &'a str,
    pub source: &'a BeatSource,
    pub beat_seconds: u32,
    pub feedback: &'a [PipelineIssue],
    pub previous: &'a [Beat],
}

impl BeatSource {
    pub fn blocks(&self) -> BlockIndex<'_> {
        self.unit
            .blocks
            .iter()
            .flatten()
            .map(|block| (block.id.as_str(), block))
            .collect()
    }
}

pub fn load_source(query: SourceQuery) -> Result<BeatSource, String> {
    let script = stored_script(query.sources.details.as_ref(), query.project_id)?;
    let unit = script_unit(&script, query.project_id, query.chapter_id)
        .ok()
        .filter(|unit| voiced_blocks(unit).next().is_some())
        .ok_or(NO_SCRIPT)?;
    let dir = query
        .projects
        .project_dir(query.project_id)
        .map_err(describe)?;
    let timing = chapter_timing(&dir, query.chapter_id)
        .map_err(describe)?
        .filter(|timing| !timing.blocks.is_empty())
        .ok_or(NO_AUDIO)?;
    let previous = StorybookFiles::new(&dir)
        .read_sheet(query.chapter_id)
        .map_err(describe)?
        .map(|sheet| sheet.beats)
        .unwrap_or_default();
    let lookbook = LookbookWorkspace::new(query.projects)
        .get(query.project_id)
        .map_err(describe)?
        .map(|book| book.entries)
        .unwrap_or_default();
    Ok(BeatSource {
        dir,
        cast: project_cast(&script),
        unit,
        timing,
        lookbook,
        previous,
    })
}

pub fn beats_prompt(input: &PromptInput) -> String {
    let target = f64::from(input.beat_seconds.max(1));
    let source = input.source;
    PROMPT
        .replace("{{SKILL}}", input.skill)
        .replace("{{BEAT_SECONDS}}", &format!("{target:.0}"))
        .replace(
            "{{MIN_SECONDS}}",
            &format!("{:.1}", target * MIN_BEAT_RATIO),
        )
        .replace(
            "{{MAX_SECONDS}}",
            &format!("{:.1}", target * MAX_BEAT_RATIO),
        )
        .replace(
            "{{TOTAL_SECONDS}}",
            &format!("{:.1}", seconds_of(source.timing.total_ms)),
        )
        .replace("{{FEEDBACK}}", &feedback_text(input.feedback))
        .replace("{{PREVIOUS}}", &previous_text(input))
        .replace("{{CAST}}", &cast_lines(&source.cast))
        .replace("{{LOOKBOOK}}", &lookbook_lines(&source.lookbook))
        .replace("{{BLOCKS}}", &block_lines(source))
}

pub fn lookbook_lines(entries: &[LookbookEntry]) -> String {
    listing(
        entries
            .iter()
            .map(|entry| {
                format!(
                    "- {} | {} | {} | {}",
                    entry.id,
                    kind_label(entry.kind),
                    entry.name,
                    variants_text(&entry.variants)
                )
            })
            .collect(),
    )
}

fn variants_text(variants: &[LookbookVariant]) -> String {
    if variants.is_empty() {
        return "none".to_string();
    }
    variants
        .iter()
        .map(variant_text)
        .collect::<Vec<_>>()
        .join("; ")
}

fn variant_text(variant: &LookbookVariant) -> String {
    let base = if variant.base { " (base)" } else { "" };
    let description: String = variant
        .description
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(VARIANT_TEXT_LIMIT)
        .collect();
    if description.is_empty() {
        format!("{} = {}{base}", variant.id, variant.name)
    } else {
        format!("{} = {}{base}: {description}", variant.id, variant.name)
    }
}

pub fn beat_range(timing: &ChapterTiming, beat: &Beat) -> Option<(usize, usize)> {
    let first = timing.position(&beat.from)?;
    let last = timing.position(&beat.to)?;
    Some((first, last))
}

pub fn seconds_of(ms: i64) -> f64 {
    ms as f64 / MS_PER_SECOND
}

pub fn describe(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn kind_label(kind: LookbookKind) -> &'static str {
    match kind {
        LookbookKind::Character => "character",
        LookbookKind::Location => "location",
        LookbookKind::Artifact => "artifact",
    }
}

fn feedback_text(feedback: &[PipelineIssue]) -> String {
    if feedback.is_empty() {
        return String::new();
    }
    let lines: Vec<String> = feedback.iter().map(issue_line).collect();
    format!("{FEEDBACK_TITLE}\n{}\n", lines.join("\n"))
}

fn issue_line(issue: &PipelineIssue) -> String {
    match &issue.target {
        Some(target) => format!("- [{target}] {}", issue.message),
        None => format!("- {}", issue.message),
    }
}

fn previous_text(input: &PromptInput) -> String {
    if input.feedback.is_empty() || input.previous.is_empty() {
        return String::new();
    }
    let lines: Vec<String> = input.previous.iter().map(previous_line).collect();
    format!("\n{PREVIOUS_TITLE}\n\n{}\n", lines.join("\n"))
}

fn previous_line(beat: &Beat) -> String {
    format!(
        "- beat:{} {}–{} | {} | characters: {} | location: {} | variants: {} | {}",
        beat.no,
        beat.from,
        beat.to,
        beat.shot,
        beat.characters.join(", "),
        beat.location.as_deref().unwrap_or("none"),
        chosen_text(beat),
        beat.prompt
    )
}

fn chosen_text(beat: &Beat) -> String {
    if beat.variants.is_empty() {
        return "none".to_string();
    }
    beat.variants
        .iter()
        .map(|(entry, variant)| format!("{entry}={variant}"))
        .collect::<Vec<_>>()
        .join(", ")
}

fn speaker_name<'a>(cast: &'a [CastMember], who: &'a str) -> &'a str {
    cast.iter()
        .find(|member| member.id == who)
        .map_or(who, |member| member.name.as_str())
}

fn block_line(block: &ScriptBlock, time: &BlockTime, cast: &[CastMember]) -> String {
    let speaker = if block.who.is_empty() {
        String::new()
    } else {
        format!(" ({})", speaker_name(cast, &block.who))
    };
    format!(
        "{} [{:.1}–{:.1}s] {}{speaker}: {}",
        block.id,
        seconds_of(time.start_ms),
        seconds_of(time.end_ms),
        block.kind,
        block.text.split_whitespace().collect::<Vec<_>>().join(" ")
    )
}

fn block_lines(source: &BeatSource) -> String {
    let blocks = source.blocks();
    listing(
        source
            .timing
            .blocks
            .iter()
            .filter_map(|time| {
                Some(block_line(
                    blocks.get(time.id.as_str())?,
                    time,
                    &source.cast,
                ))
            })
            .collect(),
    )
}

fn cast_lines(cast: &[CastMember]) -> String {
    listing(
        cast.iter()
            .map(|member| format!("- {} | {}", member.id, member.name))
            .collect(),
    )
}
