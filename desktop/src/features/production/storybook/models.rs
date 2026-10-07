use crate::features::preproduction::lookbook::models::LookbookKind;
use serde::Deserialize;
use serde::Serialize;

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
pub struct StorybookChapter {
    pub id: String,
    pub no: i64,
    pub title: String,
    pub beat_seconds: u32,
    pub total_ms: i64,
    pub beats: Vec<StorybookBeat>,
}

impl StorybookChapter {
    pub fn is_complete(&self) -> bool {
        !self.beats.is_empty() && self.beats.iter().all(|beat| beat.beat.image.is_some())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorybookEntry {
    pub id: String,
    pub kind: LookbookKind,
    pub name: String,
    pub image: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Storybook {
    pub chapters: Vec<StorybookChapter>,
    pub entries: Vec<StorybookEntry>,
}
