use crate::features::pipeline::jobs::image::ImageEngine;
use crate::features::preproduction::lookbook::models::LookbookImportSource;
use crate::features::preproduction::lookbook::models::LookbookKind;
use serde::Deserialize;
use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Beat {
    pub no: u32,
    pub scene_id: String,
    pub from: String,
    pub to: String,
    pub start_ms: i64,
    pub end_ms: i64,
    pub shot: String,
    pub characters: Vec<String>,
    pub location: Option<String>,
    pub variants: BTreeMap<String, String>,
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

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorybookBeat {
    #[serde(flatten)]
    pub beat: Beat,
    pub cast: Vec<String>,
    pub place: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorybookBlock {
    pub id: String,
    pub start_ms: i64,
    pub end_ms: i64,
    pub text: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorybookChapter {
    pub id: String,
    pub no: i64,
    pub title: String,
    pub beat_seconds: u32,
    pub total_ms: i64,
    pub beats: Vec<StorybookBeat>,
    pub blocks: Vec<StorybookBlock>,
}

impl StorybookChapter {
    pub fn is_complete(&self) -> bool {
        !self.beats.is_empty() && self.beats.iter().all(|beat| beat.beat.image.is_some())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorybookVariant {
    pub id: String,
    pub name: String,
    pub base: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorybookEntry {
    pub id: String,
    pub kind: LookbookKind,
    pub name: String,
    pub image: Option<String>,
    pub variants: Vec<StorybookVariant>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Storybook {
    pub chapters: Vec<StorybookChapter>,
    pub entries: Vec<StorybookEntry>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BeatDraft {
    pub from: String,
    pub to: String,
    pub shot: String,
    pub characters: Vec<String>,
    pub location: Option<String>,
    pub variants: BTreeMap<String, String>,
    pub prompt: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorybookSaveRequest {
    pub project_id: i64,
    pub chapter_id: String,
    pub beats: Vec<BeatDraft>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorybookRenderRequest {
    pub project_id: i64,
    pub chapter_id: String,
    pub beat_no: u32,
    #[serde(default)]
    pub engine: ImageEngine,
    #[serde(default)]
    pub prompt: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorybookImportRequest {
    pub project_id: i64,
    pub chapter_id: String,
    pub beat_no: u32,
    pub source: LookbookImportSource,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StorybookFrameRequest {
    pub project_id: i64,
    pub scene_id: String,
    pub engine: ImageEngine,
    pub prompt: String,
    pub references: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StorybookFrameResult {
    pub path: String,
}
