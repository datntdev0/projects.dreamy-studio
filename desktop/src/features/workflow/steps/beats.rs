use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::service::LookbookWorkspace;
use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::preproduction::scripting::models::ScriptUnit;
use crate::features::production::storybook::beats::build_sheet;
use crate::features::production::storybook::files::StorybookFiles;
use crate::features::production::storybook::models::Beat;
use crate::features::production::storybook::models::BeatDraft;
use crate::features::production::storybook::models::BeatSheet;
use crate::features::production::storybook::timing::BlockTime;
use crate::features::production::storybook::timing::ChapterTiming;
use crate::features::production::storybook::timing::chapter_timing;
use crate::features::workflow::agent::ask_json;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepFailure;
use crate::features::workflow::scheduler::StepOutput;
use crate::features::workflow::scheduler::StepRunner;
use crate::features::workflow::steps::failure;
use crate::features::workflow::steps::feedback_text;
use crate::features::workflow::steps::lookbook::describe;
use crate::features::workflow::steps::lookbook::kind_label;
use crate::features::workflow::steps::lookbook::listing;
use crate::features::workflow::steps::project_dir;
use crate::features::workflow::steps::script::voiced_unit;
use crate::features::workflow::steps::sources;
use crate::mcp::sources::project_cast;
use crate::models::error::AppError;
use serde::Deserialize;
use serde::Serialize;
use std::collections::HashMap;

pub const MIN_BEAT_RATIO: f64 = 0.5;
pub const MAX_BEAT_RATIO: f64 = 1.5;
const PURPOSE: &str = "workflow beats";
const PROMPT: &str = include_str!("../prompts/beats.md");
const MISSING_AUDIO: &str = "chương chưa có đủ audio";
const MS_PER_SECOND: f64 = 1000.0;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BeatsReference {
    pub beats: usize,
    pub average_seconds: f64,
    pub seconds: f64,
}

#[derive(Debug, Deserialize)]
struct RawBeats {
    #[serde(default)]
    beats: Vec<BeatDraft>,
}

pub struct ChapterScript {
    pub unit: ScriptUnit,
    pub cast: Vec<CastMember>,
}

pub struct BeatsStep;

impl StepRunner for BeatsStep {
    fn run(&self, ctx: &StepContext) -> Result<StepOutput, StepFailure> {
        let dir = project_dir(ctx)?;
        let chapter_id = ctx.job.chapter().id.as_str();
        let script = chapter_script(ctx)?;
        let timing = chapter_timing(&dir, chapter_id)
            .map_err(failure)?
            .filter(|timing| !timing.blocks.is_empty())
            .ok_or_else(|| StepFailure::skipped(MISSING_AUDIO))?;
        let lookbook = lookbook_entries(ctx).map_err(failure)?;
        ctx.check_cancel()?;
        ctx.reporter.progress(10, "Chia beat theo audio");
        let raw: RawBeats = ask_json(
            ctx,
            PURPOSE,
            &beats_prompt(ctx, &timing, &script, &lookbook),
        )?;
        ctx.check_cancel()?;
        ctx.reporter.progress(90, "Lưu beat");
        let sheet = StorybookFiles::new(&dir)
            .update_sheet(chapter_id, |sheet| {
                *sheet = build_sheet(
                    chapter_id,
                    ctx.job.beat_seconds,
                    &timing,
                    raw.beats,
                    &sheet.beats,
                )
                .ok_or_else(|| AppError::invalid("không tạo được beat hợp lệ"))?;
                Ok(())
            })
            .map_err(failure)?;
        ctx.host.storybook_changed(ctx.job.project_id);
        output_of(&sheet)
    }
}

pub fn chapter_script(ctx: &StepContext) -> Result<ChapterScript, StepFailure> {
    let sources = sources(ctx)?;
    let saved = voiced_unit(&sources, ctx.job.project_id, &ctx.job.chapter().id)?;
    let cast = project_cast(&saved.script);
    Ok(ChapterScript {
        unit: saved.unit,
        cast,
    })
}

pub fn lookbook_entries(ctx: &StepContext) -> Result<Vec<LookbookEntry>, String> {
    let projects = ctx.host.projects().map_err(describe)?;
    let book = LookbookWorkspace::new(projects)
        .get(ctx.job.project_id)
        .map_err(describe)?;
    Ok(book.map(|book| book.entries).unwrap_or_default())
}

pub fn lookbook_lines(entries: &[LookbookEntry]) -> String {
    listing(
        entries
            .iter()
            .map(|entry| {
                format!(
                    "- {} | {} | {}",
                    entry.id,
                    kind_label(entry.kind),
                    entry.name
                )
            })
            .collect(),
    )
}

pub fn beat_range(timing: &ChapterTiming, beat: &Beat) -> Option<(usize, usize)> {
    let first = timing.position(&beat.from)?;
    let last = timing.position(&beat.to)?;
    Some((first, last))
}

pub fn blocks_by_id(unit: &ScriptUnit) -> HashMap<&str, &ScriptBlock> {
    unit.blocks
        .iter()
        .flatten()
        .map(|block| (block.id.as_str(), block))
        .collect()
}

pub fn seconds_of(ms: i64) -> f64 {
    ms as f64 / MS_PER_SECOND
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

fn block_lines(timing: &ChapterTiming, script: &ChapterScript) -> String {
    let blocks = blocks_by_id(&script.unit);
    listing(
        timing
            .blocks
            .iter()
            .filter_map(|time| {
                Some(block_line(
                    blocks.get(time.id.as_str())?,
                    time,
                    &script.cast,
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

fn beats_prompt(
    ctx: &StepContext,
    timing: &ChapterTiming,
    script: &ChapterScript,
    lookbook: &[LookbookEntry],
) -> String {
    let target = f64::from(ctx.job.beat_seconds.max(1));
    PROMPT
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
            &format!("{:.1}", seconds_of(timing.total_ms)),
        )
        .replace("{{FEEDBACK}}", &feedback_text(&ctx.job.feedback))
        .replace("{{CAST}}", &cast_lines(&script.cast))
        .replace("{{LOOKBOOK}}", &lookbook_lines(lookbook))
        .replace("{{BLOCKS}}", &block_lines(timing, script))
}

fn output_of(sheet: &BeatSheet) -> Result<StepOutput, StepFailure> {
    let seconds = seconds_of(sheet.total_ms);
    let average_seconds = seconds / sheet.beats.len() as f64;
    let reference = BeatsReference {
        beats: sheet.beats.len(),
        average_seconds,
        seconds,
    };
    Ok(StepOutput {
        summary: format!(
            "{} beat, trung bình {average_seconds:.1}s",
            sheet.beats.len()
        ),
        reference: serde_json::to_value(reference).map_err(failure)?,
    })
}
