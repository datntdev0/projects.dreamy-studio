use crate::features::pipeline::jobs::image::ImageEngine;
use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use crate::features::preproduction::lookbook::service::LookbookWorkspace;
use crate::features::storyboard::files::StoryboardFiles;
use crate::features::storyboard::models::HifiFrameState;
use crate::features::storyboard::models::HifiGenerateRequest;
use crate::features::storyboard::models::HifiRender;
use crate::features::storyboard::models::HifiStatus;
use crate::features::workflow::models::LogLevel;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepFailure;
use crate::features::workflow::scheduler::StepOutput;
use crate::features::workflow::scheduler::StepRunner;
use crate::features::workflow::scheduler::lock;
use crate::features::workflow::scheduler::parallel_tasks;
use crate::features::workflow::steps::failure;
use crate::features::workflow::steps::feedback_targets;
use crate::features::workflow::steps::lookbook::art_style_of;
use crate::features::workflow::steps::project_dir;
use crate::features::workflow::storybook::Beat;
use crate::features::workflow::storybook::BeatSheet;
use crate::features::workflow::storybook::read_sheet;
use crate::features::workflow::storybook::write_sheet;
use crate::models::error::AppResult;
use chrono::SecondsFormat;
use chrono::Utc;
use serde::Deserialize;
use serde::Serialize;
use serde_json::json;
use std::collections::BTreeSet;
use std::collections::VecDeque;
use std::path::Path;
use std::sync::Mutex;
use std::sync::mpsc;
use std::sync::mpsc::Receiver;
use std::sync::mpsc::Sender;
use std::thread;

type BeatQueue = Mutex<VecDeque<(usize, Beat)>>;
type RenderedBeat = (usize, AppResult<RenderedFrame>);

const MAX_REFERENCES: usize = 3;
const PROMPT_SUFFIX: &str = "One single cinematic 16:9 storybook frame showing one moment, not a comic page: no panels, no split screen, no collage, no inset pictures, each character appears once. Consistent character designs, no text, no letters, no watermark.";
const BEAT_PREFIX: &str = "beat:";
const NO_BEATS: &str = "chương chưa có beat";

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ImagesReference {
    pub beats: usize,
    pub rendered: Vec<u32>,
    pub failed: Vec<u32>,
}

struct RenderedFrame {
    path: String,
    prompt: String,
    references: Vec<String>,
}

struct Outcome {
    rendered: Vec<u32>,
    failed: Vec<u32>,
    first_error: Option<String>,
}

struct Canvas<'a> {
    project_id: i64,
    book: &'a LookbookBook,
    style: String,
    files: StoryboardFiles,
}

pub struct ImagesStep;

impl StepRunner for ImagesStep {
    fn run(&self, ctx: &StepContext) -> Result<StepOutput, StepFailure> {
        let dir = project_dir(ctx)?;
        let mut sheet = read_sheet(&dir, &ctx.job.chapter().id)
            .map_err(failure)?
            .filter(|sheet| !sheet.beats.is_empty())
            .ok_or_else(|| StepFailure::skipped(NO_BEATS))?;
        let book = lookbook_of(ctx)?;
        let canvas = Canvas::new(ctx.job.project_id, &book, art_style_of(ctx)?, &dir);
        let targets = pending_beats(&sheet, &feedback_targets(&ctx.job.feedback, BEAT_PREFIX));
        let outcome = render_targets(ctx, &canvas, &dir, &mut sheet, &targets)?;
        finish(&sheet, targets.len(), outcome)
    }
}

impl<'a> Canvas<'a> {
    fn new(project_id: i64, book: &'a LookbookBook, style: String, dir: &Path) -> Self {
        Self {
            project_id,
            book,
            style,
            files: StoryboardFiles::new(dir),
        }
    }

    fn render(&self, ctx: &StepContext, beat: &Beat) -> AppResult<RenderedFrame> {
        let prompt = self.prompt_of(beat);
        let references = self.references_of(beat);
        let result = ctx.host.render_frame(HifiGenerateRequest {
            project_id: self.project_id,
            scene_id: beat.scene_id.clone(),
            index: 0,
            engine: ImageEngine::Codex,
            prompt: prompt.clone(),
            references: references.clone(),
        })?;
        Ok(RenderedFrame {
            path: result.path,
            prompt,
            references,
        })
    }

    fn prompt_of(&self, beat: &Beat) -> String {
        let mut parts = vec![self.style.clone(), beat.prompt.trim().to_string()];
        let cast = beat_characters(self.book, beat);
        if !cast.is_empty() {
            let described: Vec<String> = cast.iter().map(|entry| entry_text(entry)).collect();
            parts.push(format!("Characters: {}", described.join("; ")));
        }
        if let Some(place) = beat_location(self.book, beat) {
            parts.push(format!("Setting: {}", entry_text(place)));
        }
        parts.push(format!("Shot: {}", beat.shot));
        parts.push(PROMPT_SUFFIX.to_string());
        parts
            .into_iter()
            .map(|part| part.trim().trim_end_matches('.').to_string())
            .filter(|part| !part.is_empty())
            .collect::<Vec<_>>()
            .join(". ")
            + "."
    }

    fn references_of(&self, beat: &Beat) -> Vec<String> {
        let mut references: Vec<String> = beat_characters(self.book, beat)
            .into_iter()
            .chain(beat_location(self.book, beat))
            .filter_map(entry_image)
            .collect();
        references.dedup();
        references.truncate(MAX_REFERENCES);
        if references.is_empty() {
            references.extend(self.book.entries.iter().find_map(entry_image));
        }
        references
    }

    fn record(&self, beat: &Beat, frame: &RenderedFrame) -> AppResult<()> {
        let mut hifi = self.files.read_hifi()?;
        let state = hifi
            .frames
            .entry(format!("{}#0", beat.scene_id))
            .or_insert_with(HifiFrameState::default);
        let no = state
            .renders
            .iter()
            .map(|render| render.no)
            .max()
            .unwrap_or(0)
            + 1;
        state.renders.push(HifiRender {
            no,
            path: frame.path.clone(),
            at: Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true),
            refs: frame.references.clone(),
        });
        state.status = HifiStatus::Done;
        state.active = Some(no);
        state.prompt = frame.prompt.clone();
        self.files.write_hifi(&hifi)
    }
}

pub fn lookbook_of(ctx: &StepContext) -> Result<LookbookBook, StepFailure> {
    let projects = ctx.host.projects().map_err(failure)?;
    let book = LookbookWorkspace::new(projects)
        .get(ctx.job.project_id)
        .map_err(failure)?;
    Ok(book.unwrap_or_default())
}

pub fn has_image(beat: &Beat) -> bool {
    beat.image
        .as_deref()
        .is_some_and(|path| Path::new(path).is_file())
}

pub fn find_entry<'a>(book: &'a LookbookBook, key: &str) -> Option<&'a LookbookEntry> {
    book.entries
        .iter()
        .find(|entry| entry.id == key)
        .or_else(|| {
            book.entries
                .iter()
                .find(|entry| entry.name.eq_ignore_ascii_case(key))
        })
}

pub fn beat_characters<'a>(book: &'a LookbookBook, beat: &Beat) -> Vec<&'a LookbookEntry> {
    beat.characters
        .iter()
        .filter_map(|key| find_entry(book, key))
        .collect()
}

pub fn beat_location<'a>(book: &'a LookbookBook, beat: &Beat) -> Option<&'a LookbookEntry> {
    find_entry(book, beat.location.as_deref()?)
}

pub fn entry_text(entry: &LookbookEntry) -> String {
    format!("{}: {}", entry.name, entry.description.trim())
}

fn variant_image(variant: &LookbookVariant) -> Option<String> {
    let version = variant
        .active
        .and_then(|active| variant.versions.iter().find(|version| version.no == active))
        .or_else(|| variant.versions.last())?;
    Path::new(&version.path)
        .is_file()
        .then(|| version.path.clone())
}

pub fn entry_image(entry: &LookbookEntry) -> Option<String> {
    let mut variants: Vec<&LookbookVariant> = entry.variants.iter().collect();
    variants.sort_by_key(|variant| !variant.base);
    variants.into_iter().find_map(variant_image)
}

fn pending_beats(sheet: &BeatSheet, targeted: &BTreeSet<String>) -> Vec<usize> {
    sheet
        .beats
        .iter()
        .enumerate()
        .filter(|(_, beat)| !has_image(beat) || targeted.contains(&beat.no.to_string()))
        .map(|(index, _)| index)
        .collect()
}

fn render_targets(
    ctx: &StepContext,
    canvas: &Canvas,
    dir: &Path,
    sheet: &mut BeatSheet,
    targets: &[usize],
) -> Result<Outcome, StepFailure> {
    let workers = parallel_tasks(ctx.host).min(targets.len());
    let queue: BeatQueue = Mutex::new(
        targets
            .iter()
            .map(|index| (*index, sheet.beats[*index].clone()))
            .collect(),
    );
    let (sender, frames) = mpsc::channel();
    let outcome = thread::scope(|scope| {
        for _ in 0..workers {
            let sender = sender.clone();
            let queue = &queue;
            scope.spawn(move || render_queued(ctx, canvas, queue, &sender));
        }
        drop(sender);
        save_rendered(ctx, canvas, dir, sheet, targets.len(), frames)
    })?;
    ctx.check_cancel()?;
    Ok(outcome)
}

fn render_queued(
    ctx: &StepContext,
    canvas: &Canvas,
    queue: &BeatQueue,
    frames: &Sender<RenderedBeat>,
) {
    while !ctx.is_cancelled() {
        let Some((index, beat)) = lock(queue).pop_front() else {
            break;
        };
        if frames.send((index, canvas.render(ctx, &beat))).is_err() {
            break;
        }
    }
}

fn save_rendered(
    ctx: &StepContext,
    canvas: &Canvas,
    dir: &Path,
    sheet: &mut BeatSheet,
    total: usize,
    frames: Receiver<RenderedBeat>,
) -> Result<Outcome, StepFailure> {
    let mut outcome = Outcome {
        rendered: Vec::new(),
        failed: Vec::new(),
        first_error: None,
    };
    for (done, (index, frame)) in frames.iter().enumerate() {
        let no = sheet.beats[index].no;
        match frame {
            Ok(frame) => {
                save_frame(canvas, dir, sheet, index, &frame)?;
                outcome.rendered.push(no);
            }
            Err(error) => {
                ctx.reporter
                    .log(LogLevel::Warn, &format!("tranh beat {no} lỗi: {error}"));
                outcome.failed.push(no);
                outcome.first_error.get_or_insert(error.to_string());
            }
        }
        let percent = (done + 1) * 100 / total;
        ctx.reporter
            .progress(percent as u8, &format!("{}/{total} tranh", done + 1));
    }
    outcome.rendered.sort_unstable();
    outcome.failed.sort_unstable();
    Ok(outcome)
}

fn save_frame(
    canvas: &Canvas,
    dir: &Path,
    sheet: &mut BeatSheet,
    index: usize,
    frame: &RenderedFrame,
) -> Result<(), StepFailure> {
    sheet.beats[index].image = Some(frame.path.clone());
    write_sheet(dir, sheet).map_err(failure)?;
    canvas.record(&sheet.beats[index], frame).map_err(failure)
}

fn finish(sheet: &BeatSheet, total: usize, outcome: Outcome) -> Result<StepOutput, StepFailure> {
    if outcome.rendered.is_empty()
        && let Some(error) = outcome.first_error
    {
        return Err(StepFailure::Failed(error));
    }
    let summary = if total == 0 {
        "Tranh đã đủ".to_string()
    } else {
        format!("Vẽ {}/{total} tranh", outcome.rendered.len())
    };
    Ok(StepOutput {
        summary,
        reference: json!(ImagesReference {
            beats: sheet.beats.len(),
            rendered: outcome.rendered,
            failed: outcome.failed,
        }),
    })
}
