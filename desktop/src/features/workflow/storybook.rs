use crate::features::project::files::read_json;
use crate::features::project::files::write_json;
use crate::models::error::AppResult;
use serde::Deserialize;
use serde::Serialize;
use std::path::Path;
use std::path::PathBuf;

const STORYBOOK_DIR: &str = "workflow/storybook";
const SCENE_PREFIX: &str = "wf";
const CHAPTER_KEY: usize = 12;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Beat {
    pub no: u32,
    pub scene_id: String,
    pub from: String,
    pub to: String,
    pub start_ms: i64,
    pub end_ms: i64,
    pub summary: String,
    pub shot: String,
    pub characters: Vec<String>,
    pub location: Option<String>,
    pub prompt: String,
    pub image: Option<String>,
}

impl Beat {
    pub fn target(&self) -> String {
        format!("beat:{}", self.no)
    }

    pub fn duration_ms(&self) -> i64 {
        self.end_ms - self.start_ms
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BeatSheet {
    pub chapter_id: String,
    pub beat_seconds: u32,
    pub total_ms: i64,
    pub beats: Vec<Beat>,
}

pub fn sheet_path(project_dir: &Path, chapter_id: &str) -> PathBuf {
    project_dir
        .join(STORYBOOK_DIR)
        .join(format!("{chapter_id}.json"))
}

pub fn read_sheet(project_dir: &Path, chapter_id: &str) -> AppResult<Option<BeatSheet>> {
    read_json(&sheet_path(project_dir, chapter_id))
}

pub fn write_sheet(project_dir: &Path, sheet: &BeatSheet) -> AppResult<()> {
    let path = sheet_path(project_dir, &sheet.chapter_id);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    write_json(&path, sheet)
}

pub fn scene_id(chapter_id: &str, no: u32) -> String {
    let key: String = chapter_id.chars().take(CHAPTER_KEY).collect();
    format!("{SCENE_PREFIX}{key}b{no}")
}
