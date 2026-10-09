use crate::features::pipeline::job::TaskOutcome;
use crate::features::pipeline::jobs::image::ImageEngine;
use crate::features::pipeline::jobs::review::failed;
use crate::features::pipeline::jobs::storybook::StorybookHost;
use crate::features::pipeline::log::TaskLog;
use crate::features::pipeline::models::LogLevel;
use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::production::storybook::files::StorybookFiles;
use crate::features::production::storybook::models::Beat;
use crate::features::production::storybook::models::StorybookFrameRequest;
use crate::features::production::storybook::prompt::beat_prompt;
use crate::features::production::storybook::prompt::beat_references;
use crate::models::error::AppResult;
use std::collections::HashMap;
use std::collections::VecDeque;
use std::path::Path;
use std::sync::Mutex;
use std::sync::MutexGuard;
use std::sync::PoisonError;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::Ordering;
use std::sync::mpsc;
use std::sync::mpsc::Receiver;
use std::sync::mpsc::Sender;
use std::thread;

const CORRECTIONS_TITLE: &str = "Corrections from the previous attempt (fix every one of them):";

type BeatQueue = Mutex<VecDeque<Beat>>;
type Frame = (u32, AppResult<String>);

pub type BeatNotes = HashMap<u32, Vec<String>>;

pub struct Canvas<'a> {
    pub host: &'a dyn StorybookHost,
    pub project_id: i64,
    pub engine: ImageEngine,
    pub book: &'a LookbookBook,
    pub style: &'a str,
}

pub struct Round<'a> {
    pub dir: &'a Path,
    pub chapter_id: &'a str,
    pub beats: Vec<Beat>,
    pub notes: &'a BeatNotes,
    pub workers: usize,
    pub log: &'a TaskLog,
    pub progress: &'a dyn Fn(usize, usize),
    pub cancel: &'a AtomicBool,
}

#[derive(Debug, Default)]
pub struct Rendered {
    pub drawn: Vec<u32>,
    pub failed: Vec<(u32, String)>,
}

impl Canvas<'_> {
    fn render(&self, beat: &Beat, notes: &BeatNotes) -> AppResult<String> {
        let result = self.host.render_frame(StorybookFrameRequest {
            project_id: self.project_id,
            scene_id: beat.scene_id.clone(),
            engine: self.engine,
            prompt: self.prompt_of(beat, notes),
            references: beat_references(self.book, beat),
        })?;
        Ok(result.path)
    }

    fn prompt_of(&self, beat: &Beat, notes: &BeatNotes) -> String {
        let prompt = beat_prompt(self.book, self.style, beat);
        match notes.get(&beat.no).filter(|lines| !lines.is_empty()) {
            Some(lines) => format!("{prompt}\n{CORRECTIONS_TITLE}\n{}", lines.join("\n")),
            None => prompt,
        }
    }
}

pub fn render_round(canvas: &Canvas, round: Round) -> Result<Rendered, TaskOutcome> {
    let total = round.beats.len();
    let workers = round.workers.clamp(1, total.max(1));
    let queue: BeatQueue = Mutex::new(round.beats.iter().cloned().collect());
    let (sender, frames) = mpsc::channel();
    thread::scope(|scope| {
        for _ in 0..workers {
            let sender = sender.clone();
            let queue = &queue;
            let notes = round.notes;
            let cancel = round.cancel;
            scope.spawn(move || render_queued(canvas, queue, notes, cancel, &sender));
        }
        drop(sender);
        collect(&round, total, frames)
    })
}

fn render_queued(
    canvas: &Canvas,
    queue: &BeatQueue,
    notes: &BeatNotes,
    cancel: &AtomicBool,
    frames: &Sender<Frame>,
) {
    while !cancel.load(Ordering::SeqCst) {
        let Some(beat) = lock(queue).pop_front() else {
            break;
        };
        if frames.send((beat.no, canvas.render(&beat, notes))).is_err() {
            break;
        }
    }
}

fn collect(round: &Round, total: usize, frames: Receiver<Frame>) -> Result<Rendered, TaskOutcome> {
    let files = StorybookFiles::new(round.dir);
    let mut rendered = Rendered::default();
    for (done, (no, frame)) in frames.iter().enumerate() {
        match frame {
            Ok(path) => {
                files
                    .set_image(round.chapter_id, no, Some(path))
                    .map_err(failed)?;
                round.log.line(&format!("drew beat {no}"));
                rendered.drawn.push(no);
            }
            Err(error) => {
                round
                    .log
                    .level(LogLevel::Warn, &format!("beat {no} failed: {error}"));
                rendered.failed.push((no, error.to_string()));
            }
        }
        (round.progress)(done + 1, total);
    }
    rendered.drawn.sort_unstable();
    rendered.failed.sort_unstable_by_key(|(no, _)| *no);
    Ok(rendered)
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}
