use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::workflow::storybook::Beat;
use serde::Serialize;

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
