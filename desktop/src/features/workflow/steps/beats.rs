use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::service::LookbookWorkspace;
use crate::features::preproduction::scripting::apply::script_unit;
use crate::features::preproduction::scripting::apply::stored_script;
use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::preproduction::scripting::models::ScriptUnit;
use crate::features::project::models::ProjectSummary;
use crate::features::storyboard::files::StoryboardFiles;
use crate::features::storyboard::models::AssetPick;
use crate::features::storyboard::models::StoryboardFrame;
use crate::features::storyboard::models::StoryboardScene;
use crate::features::workflow::agent::ask_json;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepFailure;
use crate::features::workflow::scheduler::StepOutput;
use crate::features::workflow::scheduler::StepRunner;
use crate::features::workflow::source::project_of;
use crate::features::workflow::steps::failure;
use crate::features::workflow::steps::feedback_text;
use crate::features::workflow::steps::lookbook::describe;
use crate::features::workflow::steps::lookbook::kind_label;
use crate::features::workflow::steps::lookbook::listing;
use crate::features::workflow::steps::project_dir;
use crate::features::workflow::steps::sources;
use crate::features::workflow::storybook::Beat;
use crate::features::workflow::storybook::BeatSheet;
use crate::features::workflow::storybook::read_sheet;
use crate::features::workflow::storybook::scene_id;
use crate::features::workflow::storybook::write_sheet;
use crate::features::workflow::timing::BlockTime;
use crate::features::workflow::timing::ChapterTiming;
use crate::features::workflow::timing::chapter_timing;
use crate::mcp::sources::project_cast;
use crate::models::error::AppResult;
use serde::Deserialize;
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;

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

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct RawBeat {
    from: String,
    to: String,
    summary: String,
    shot: String,
    characters: Vec<String>,
    location: Option<String>,
    prompt: String,
}

#[derive(Debug, Deserialize)]
struct RawBeats {
    #[serde(default)]
    beats: Vec<RawBeat>,
}

struct Span {
    first: usize,
    last: usize,
    raw: RawBeat,
}

pub struct ChapterScript {
    pub unit: ScriptUnit,
    pub cast: Vec<CastMember>,
}

pub struct BeatsStep;

impl StepRunner for BeatsStep {
    fn run(&self, ctx: &StepContext) -> Result<StepOutput, StepFailure> {
        let dir = project_dir(ctx)?;
        let chapter_id = ctx.job.chapter.id.as_str();
        let timing = chapter_timing(&dir, chapter_id)
            .map_err(failure)?
            .filter(|timing| !timing.blocks.is_empty())
            .ok_or_else(|| StepFailure::failed(MISSING_AUDIO))?;
        let script = chapter_script(ctx)?;
        let lookbook = lookbook_entries(ctx).map_err(failure)?;
        ctx.check_cancel()?;
        ctx.reporter.progress(10, "Chia beat theo audio");
        let raw: RawBeats = ask_json(
            ctx,
            PURPOSE,
            &beats_prompt(ctx, &timing, &script, &lookbook),
        )?;
        ctx.check_cancel()?;
        let spans = repair(resolve_all(raw.beats, &timing), timing.blocks.len());
        if spans.is_empty() {
            return Err(StepFailure::failed("không tạo được beat hợp lệ"));
        }
        let mut beats = build_beats(chapter_id, &timing, spans);
        let previous = read_sheet(&dir, chapter_id).ok().flatten();
        keep_images(
            &mut beats,
            previous.map(|sheet| sheet.beats).unwrap_or_default(),
        );
        let sheet = BeatSheet {
            chapter_id: chapter_id.to_string(),
            beat_seconds: ctx.job.beat_seconds,
            total_ms: timing.total_ms,
            beats,
        };
        ctx.reporter.progress(90, "Lưu beat");
        write_sheet(&dir, &sheet).map_err(failure)?;
        mirror_board(&dir, &sheet, &lookbook).map_err(failure)?;
        output_of(&sheet)
    }
}

pub fn chapter_script(ctx: &StepContext) -> Result<ChapterScript, StepFailure> {
    let sources = sources(ctx)?;
    let project: ProjectSummary = project_of(&sources, ctx.job.project_id).map_err(failure)?;
    let script = stored_script(sources.details.as_ref(), ctx.job.project_id).map_err(failure)?;
    let unit = script_unit(&script, ctx.job.project_id, &ctx.job.chapter.id).map_err(failure)?;
    let cast = project_cast(&project, &script, &sources).map_err(failure)?;
    Ok(ChapterScript { unit, cast })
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

fn resolve(raw: RawBeat, timing: &ChapterTiming) -> Option<Span> {
    let first = timing.position(&raw.from)?;
    let last = timing.position(&raw.to)?;
    Some(Span {
        first: first.min(last),
        last: first.max(last),
        raw,
    })
}

fn resolve_all(raws: Vec<RawBeat>, timing: &ChapterTiming) -> Vec<Span> {
    raws.into_iter()
        .filter_map(|raw| resolve(raw, timing))
        .collect()
}

fn close_gap(kept: &mut [Span], span: &mut Span) {
    match kept.last_mut() {
        Some(previous) => previous.last = span.first - 1,
        None => span.first = 0,
    }
}

fn repair(mut spans: Vec<Span>, block_count: usize) -> Vec<Span> {
    spans.sort_by_key(|span| span.first);
    let mut kept: Vec<Span> = Vec::new();
    for mut span in spans {
        let next = kept.last().map_or(0, |previous| previous.last + 1);
        if span.last < next {
            continue;
        }
        if span.first < next {
            span.first = next;
        } else if span.first > next {
            close_gap(&mut kept, &mut span);
        }
        kept.push(span);
    }
    if let Some(last) = kept.last_mut() {
        last.last = block_count - 1;
    }
    kept
}

fn beat_of(chapter_id: &str, timing: &ChapterTiming, no: u32, span: Span) -> Beat {
    let start_ms = if no == 1 {
        0
    } else {
        timing.blocks[span.first].start_ms
    };
    Beat {
        no,
        scene_id: scene_id(chapter_id, no),
        from: timing.blocks[span.first].id.clone(),
        to: timing.blocks[span.last].id.clone(),
        start_ms,
        end_ms: 0,
        summary: span.raw.summary,
        shot: span.raw.shot,
        characters: span.raw.characters,
        location: span
            .raw
            .location
            .filter(|id| !id.trim().is_empty() && id != "null"),
        prompt: span.raw.prompt,
        image: None,
    }
}

fn close_ends(beats: &mut [Beat], total_ms: i64) {
    let ends: Vec<i64> = beats
        .iter()
        .skip(1)
        .map(|beat| beat.start_ms)
        .chain(std::iter::once(total_ms))
        .collect();
    for (beat, end_ms) in beats.iter_mut().zip(ends) {
        beat.end_ms = end_ms;
    }
}

fn build_beats(chapter_id: &str, timing: &ChapterTiming, spans: Vec<Span>) -> Vec<Beat> {
    let mut beats: Vec<Beat> = spans
        .into_iter()
        .zip(1..)
        .map(|(span, no)| beat_of(chapter_id, timing, no, span))
        .collect();
    close_ends(&mut beats, timing.total_ms);
    beats
}

fn keep_images(beats: &mut [Beat], previous: Vec<Beat>) {
    for beat in beats {
        beat.image = previous
            .iter()
            .find(|old| old.scene_id == beat.scene_id && old.from == beat.from && old.to == beat.to)
            .and_then(|old| old.image.clone());
    }
}

fn name_of<'a>(lookbook: &'a [LookbookEntry], id: &str) -> Option<&'a str> {
    lookbook
        .iter()
        .find(|entry| entry.id == id)
        .map(|entry| entry.name.as_str())
}

fn scene_of(beat: &Beat, lookbook: &[LookbookEntry]) -> StoryboardScene {
    let cast: Vec<String> = beat
        .characters
        .iter()
        .filter_map(|id| name_of(lookbook, id))
        .map(str::to_string)
        .collect();
    let setting = beat.location.as_ref().map(|id| AssetPick {
        id: Some(id.clone()),
        name: name_of(lookbook, id).unwrap_or_default().to_string(),
    });
    StoryboardScene {
        id: beat.scene_id.clone(),
        title: format!("Beat {}", beat.no),
        description: beat.summary.clone(),
        prompt: beat.prompt.clone(),
        panels: Vec::new(),
        stale: false,
        sheet: Default::default(),
        frames: vec![StoryboardFrame {
            index: 0,
            row: 0,
            col: 0,
            path: String::new(),
        }],
        setting,
        cast: Some(cast),
        outfits: Default::default(),
    }
}

fn mirror_board(dir: &Path, sheet: &BeatSheet, lookbook: &[LookbookEntry]) -> AppResult<()> {
    let files = StoryboardFiles::new(dir);
    let mut board = files.read_board()?;
    let scenes = sheet
        .beats
        .iter()
        .map(|beat| scene_of(beat, lookbook))
        .collect();
    board.chapters.insert(sheet.chapter_id.clone(), scenes);
    files.write_board(&board)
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
