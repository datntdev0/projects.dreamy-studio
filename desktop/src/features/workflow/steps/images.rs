use crate::features::pipeline::jobs::image::ImageEngine;
use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::service::LookbookWorkspace;
use crate::features::production::storybook::files::StorybookFiles;
use crate::features::production::storybook::models::Beat;
use crate::features::production::storybook::models::BeatSheet;
use crate::features::production::storybook::models::StorybookFrameRequest;
use crate::features::production::storybook::prompt::beat_prompt;
use crate::features::production::storybook::prompt::beat_references;
use crate::features::production::storybook::rules::has_image;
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
use crate::models::error::AppResult;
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
type RenderedBeat = (usize, AppResult<String>);

const BEAT_PREFIX: &str = "beat:";
const NO_BEATS: &str = "chương chưa có beat";

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ImagesReference {
    pub beats: usize,
    pub rendered: Vec<u32>,
    pub failed: Vec<u32>,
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
}

pub struct ImagesStep;

impl StepRunner for ImagesStep {
    fn run(&self, ctx: &StepContext) -> Result<StepOutput, StepFailure> {
        let dir = project_dir(ctx)?;
        let sheet = StorybookFiles::new(&dir)
            .read_sheet(&ctx.job.chapter().id)
            .map_err(failure)?
            .filter(|sheet| !sheet.beats.is_empty())
            .ok_or_else(|| StepFailure::skipped(NO_BEATS))?;
        let book = lookbook_of(ctx)?;
        let canvas = Canvas::new(ctx.job.project_id, &book, art_style_of(ctx)?);
        let targets = pending_beats(&sheet, &feedback_targets(&ctx.job.feedback, BEAT_PREFIX));
        let outcome = render_targets(ctx, &canvas, &dir, &sheet, &targets)?;
        ctx.host.storybook_changed(ctx.job.project_id);
        finish(&sheet, targets.len(), outcome)
    }
}

impl<'a> Canvas<'a> {
    fn new(project_id: i64, book: &'a LookbookBook, style: String) -> Self {
        Self {
            project_id,
            book,
            style,
        }
    }

    fn render(&self, ctx: &StepContext, beat: &Beat) -> AppResult<String> {
        let result = ctx.host.render_frame(StorybookFrameRequest {
            project_id: self.project_id,
            scene_id: beat.scene_id.clone(),
            engine: ImageEngine::Codex,
            prompt: beat_prompt(self.book, &self.style, beat),
            references: beat_references(self.book, beat),
        })?;
        Ok(result.path)
    }
}

pub fn lookbook_of(ctx: &StepContext) -> Result<LookbookBook, StepFailure> {
    let projects = ctx.host.projects().map_err(failure)?;
    let book = LookbookWorkspace::new(projects)
        .get(ctx.job.project_id)
        .map_err(failure)?;
    Ok(book.unwrap_or_default())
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
    sheet: &BeatSheet,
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
        save_rendered(ctx, dir, sheet, targets.len(), frames)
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
    dir: &Path,
    sheet: &BeatSheet,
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
                save_frame(dir, sheet, index, frame)?;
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
    dir: &Path,
    sheet: &BeatSheet,
    index: usize,
    path: String,
) -> Result<(), StepFailure> {
    StorybookFiles::new(dir)
        .set_image(&sheet.chapter_id, sheet.beats[index].no, Some(path))
        .map_err(failure)?;
    Ok(())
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
