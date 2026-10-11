use crate::features::pipeline::jobs::image::ImageEngine;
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
use std::path::Path;
use std::sync::Mutex;
use std::sync::PoisonError;

pub type BeatNotes = HashMap<u32, Vec<String>>;

const CORRECTIONS_TITLE: &str = "Corrections from the previous attempt (fix every one of them):";
const BEAT_ID_PREFIX: &str = "beat-";
const BEAT_LABEL: &str = "Beat";

pub struct Canvas<'a> {
    pub host: &'a dyn StorybookHost,
    pub project_id: i64,
    pub engine: ImageEngine,
    pub book: &'a LookbookBook,
    pub style: &'a str,
}

pub struct Easel<'a> {
    canvas: Canvas<'a>,
    files: StorybookFiles,
    chapter_id: &'a str,
    log: &'a TaskLog,
    saving: Mutex<()>,
}

impl Canvas<'_> {
    fn render(&self, beat: &Beat, notes: &[String]) -> AppResult<String> {
        let result = self.host.render_frame(StorybookFrameRequest {
            project_id: self.project_id,
            scene_id: beat.scene_id.clone(),
            engine: self.engine,
            prompt: self.prompt_of(beat, notes),
            references: beat_references(self.book, beat),
        })?;
        Ok(result.path)
    }

    fn prompt_of(&self, beat: &Beat, notes: &[String]) -> String {
        let prompt = beat_prompt(self.book, self.style, beat);
        if notes.is_empty() {
            return prompt;
        }
        format!("{prompt}\n{CORRECTIONS_TITLE}\n{}", notes.join("\n"))
    }
}

impl<'a> Easel<'a> {
    pub fn new(canvas: Canvas<'a>, dir: &Path, chapter_id: &'a str, log: &'a TaskLog) -> Self {
        Self {
            canvas,
            files: StorybookFiles::new(dir),
            chapter_id,
            log,
            saving: Mutex::new(()),
        }
    }

    pub fn draw(&self, beat: &Beat, notes: &[String]) -> Result<Beat, String> {
        let drawn = self
            .canvas
            .render(beat, notes)
            .and_then(|path| self.save(beat, path));
        match drawn {
            Ok(drawn) => {
                self.log.line(&format!("drew beat {}", beat.no));
                self.canvas.host.storybook_changed(self.canvas.project_id);
                Ok(drawn)
            }
            Err(error) => {
                self.log
                    .level(LogLevel::Warn, &format!("beat {} failed: {error}", beat.no));
                Err(error.to_string())
            }
        }
    }

    fn save(&self, beat: &Beat, path: String) -> AppResult<Beat> {
        let _saving = self.saving.lock().unwrap_or_else(PoisonError::into_inner);
        self.files
            .set_image(self.chapter_id, beat.no, Some(path.clone()))?;
        Ok(Beat {
            image: Some(path),
            ..beat.clone()
        })
    }
}

pub fn beat_id(no: u32) -> String {
    format!("{BEAT_ID_PREFIX}{no}")
}

pub fn beat_label(no: u32) -> String {
    format!("{BEAT_LABEL} {no}")
}

pub fn beat_no_of(id: &str) -> Option<u32> {
    id.strip_prefix(BEAT_ID_PREFIX)?.parse().ok()
}
