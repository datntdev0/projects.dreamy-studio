use crate::features::character::models::CharacterEngine;
use serde::Deserialize;
use serde::Serialize;
use std::collections::BTreeMap;

pub const BOARD_FORMAT: &str = "dreamy-storyboard";
pub const BOARD_VERSION: u32 = 1;

fn board_format() -> String {
    BOARD_FORMAT.to_string()
}

fn board_version() -> u32 {
    BOARD_VERSION
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PromptState {
    #[default]
    Empty,
    Composing,
    Ready,
    Stale,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SheetState {
    #[default]
    None,
    Rendering,
    Done,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoryboardSheet {
    #[serde(default)]
    pub state: SheetState,
    #[serde(default)]
    pub path: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoryboardFrame {
    pub index: u32,
    #[serde(default)]
    pub row: u32,
    #[serde(default)]
    pub col: u32,
    pub path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoryboardScene {
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub prompt: String,
    #[serde(default)]
    pub prompt_state: PromptState,
    #[serde(default)]
    pub sheet: StoryboardSheet,
    #[serde(default)]
    pub frames: Vec<StoryboardFrame>,
}

impl StoryboardScene {
    pub fn is_complete(&self) -> bool {
        self.sheet.state == SheetState::Done && !self.frames.is_empty()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoryboardChapter {
    pub id: String,
    #[serde(default)]
    pub no: i64,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub scenes: Vec<StoryboardScene>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Storyboard {
    #[serde(default)]
    pub project_id: i64,
    #[serde(default)]
    pub style: String,
    #[serde(default)]
    pub engine: CharacterEngine,
    #[serde(default)]
    pub chapters: Vec<StoryboardChapter>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardFile {
    #[serde(default = "board_format")]
    pub format: String,
    #[serde(default = "board_version")]
    pub version: u32,
    #[serde(default)]
    pub engine: CharacterEngine,
    #[serde(default)]
    pub chapters: BTreeMap<String, Vec<StoryboardScene>>,
}

impl Default for BoardFile {
    fn default() -> Self {
        Self {
            format: board_format(),
            version: board_version(),
            engine: CharacterEngine::default(),
            chapters: BTreeMap::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoryboardComposeRequest {
    pub project_id: i64,
    pub scene_id: String,
    #[serde(default)]
    pub chapter_title: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub description: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoryboardRenderRequest {
    pub project_id: i64,
    pub scene_id: String,
    pub prompt: String,
    pub panels: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoryboardRenderResult {
    pub sheet: String,
    pub frames: Vec<StoryboardFrame>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoryboardCutRequest {
    pub project_id: i64,
    pub scene_id: String,
    pub sheet: String,
    pub panels: u32,
}
