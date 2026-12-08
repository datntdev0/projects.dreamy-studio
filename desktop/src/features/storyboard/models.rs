use crate::features::pipeline::jobs::image::ImageEngine;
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
    #[serde(default, skip_serializing)]
    pub panels: Vec<String>,
    #[serde(default)]
    pub stale: bool,
    #[serde(default)]
    pub sheet: StoryboardSheet,
    #[serde(default)]
    pub frames: Vec<StoryboardFrame>,
    #[serde(default)]
    pub setting: Option<AssetPick>,
    #[serde(default)]
    pub cast: Option<Vec<String>>,
    #[serde(default)]
    pub outfits: BTreeMap<String, AssetPick>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetPick {
    #[serde(default)]
    pub id: Option<String>,
    #[serde(default)]
    pub name: String,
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
    pub engine: ImageEngine,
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
    pub engine: ImageEngine,
    #[serde(default)]
    pub chapters: BTreeMap<String, Vec<StoryboardScene>>,
}

impl Default for BoardFile {
    fn default() -> Self {
        Self {
            format: board_format(),
            version: board_version(),
            engine: ImageEngine::default(),
            chapters: BTreeMap::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoryboardCharacter {
    pub name: String,
    pub color: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoryboardRenderRequest {
    pub project_id: i64,
    pub scene_id: String,
    pub description: String,
    #[serde(default)]
    pub prompt: String,
    #[serde(default)]
    pub characters: Vec<StoryboardCharacter>,
    #[serde(default)]
    pub references: Vec<String>,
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
}

pub const HIFI_FORMAT: &str = "dreamy-storyboard-hifi";
pub const HIFI_VERSION: u32 = 1;

fn hifi_format() -> String {
    HIFI_FORMAT.to_string()
}

fn hifi_version() -> u32 {
    HIFI_VERSION
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HifiStatus {
    #[default]
    Pending,
    Queued,
    Resolving,
    Generating,
    #[serde(alias = "review", alias = "approved")]
    Done,
    Blocked,
    Failed,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HifiRefPolicy {
    #[default]
    Gate,
    Guess,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HifiSettings {
    #[serde(default)]
    pub ref_policy: HifiRefPolicy,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HifiRender {
    pub no: u32,
    pub path: String,
    #[serde(default)]
    pub at: String,
    #[serde(default)]
    pub refs: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HifiFrameState {
    #[serde(default)]
    pub status: HifiStatus,
    #[serde(default)]
    pub renders: Vec<HifiRender>,
    #[serde(default)]
    pub active: Option<u32>,
    #[serde(default)]
    pub cast: Option<Vec<String>>,
    #[serde(default)]
    pub extra: Vec<String>,
    #[serde(default)]
    pub removed: Vec<String>,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub prompt: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HifiSceneState {
    #[serde(default)]
    pub looks: BTreeMap<String, String>,
    #[serde(default)]
    pub location: Option<String>,
    #[serde(default)]
    pub location_variant: Option<String>,
    #[serde(default)]
    pub cast: Option<Vec<String>>,
    #[serde(default)]
    pub props: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoryboardHifi {
    #[serde(default)]
    pub project_id: i64,
    #[serde(default)]
    pub settings: HifiSettings,
    #[serde(default)]
    pub scenes: BTreeMap<String, HifiSceneState>,
    #[serde(default)]
    pub frames: BTreeMap<String, HifiFrameState>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HifiFile {
    #[serde(default = "hifi_format")]
    pub format: String,
    #[serde(default = "hifi_version")]
    pub version: u32,
    #[serde(default)]
    pub settings: HifiSettings,
    #[serde(default)]
    pub scenes: BTreeMap<String, HifiSceneState>,
    #[serde(default)]
    pub frames: BTreeMap<String, HifiFrameState>,
}

impl Default for HifiFile {
    fn default() -> Self {
        Self {
            format: hifi_format(),
            version: hifi_version(),
            settings: HifiSettings::default(),
            scenes: BTreeMap::new(),
            frames: BTreeMap::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HifiGenerateRequest {
    pub project_id: i64,
    pub scene_id: String,
    pub index: u32,
    #[serde(default)]
    pub engine: ImageEngine,
    pub prompt: String,
    #[serde(default)]
    pub references: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HifiGenerateResult {
    pub path: String,
}
