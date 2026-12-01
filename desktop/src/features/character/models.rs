use crate::features::artstyle::presets::DEFAULT_ART_STYLE_ID;
use chrono::SecondsFormat;
use chrono::Utc;
use serde::Deserialize;
use serde::Serialize;
use std::path::Path;

fn default_style() -> String {
    DEFAULT_ART_STYLE_ID.to_string()
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CharacterEngine {
    #[default]
    Flow,
    Codex,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SheetSource {
    Generated,
    Uploaded,
    Library,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CharacterRole {
    Main,
    #[default]
    Support,
    Extra,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetFile {
    pub path: String,
    pub source: SheetSource,
    #[serde(default)]
    pub engine: Option<CharacterEngine>,
    #[serde(default)]
    pub prompt: String,
    #[serde(default)]
    pub reference: bool,
    #[serde(default)]
    pub at: String,
}

impl SheetFile {
    pub fn imported(path: &Path, source: SheetSource) -> Self {
        Self {
            path: path.to_string_lossy().into_owned(),
            source,
            engine: None,
            prompt: String::new(),
            reference: false,
            at: now_stamp(),
        }
    }

    pub fn generated(
        path: &Path,
        engine: CharacterEngine,
        prompt: String,
        reference: bool,
    ) -> Self {
        Self {
            path: path.to_string_lossy().into_owned(),
            source: SheetSource::Generated,
            engine: Some(engine),
            prompt,
            reference,
            at: now_stamp(),
        }
    }
}

fn now_stamp() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetVersion {
    pub no: i64,
    #[serde(flatten)]
    pub file: SheetFile,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CharacterOutfit {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub base: bool,
    #[serde(default)]
    pub desc: String,
    #[serde(default)]
    pub prompt: String,
    #[serde(default)]
    pub versions: Vec<SheetVersion>,
    #[serde(default)]
    pub active: Option<i64>,
}

impl CharacterOutfit {
    pub fn has_active_sheet(&self) -> bool {
        self.active
            .is_some_and(|active| self.versions.iter().any(|version| version.no == active))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Character {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub kb_id: Option<String>,
    #[serde(default)]
    pub role: CharacterRole,
    #[serde(default)]
    pub look: String,
    #[serde(default)]
    pub outfits: Vec<CharacterOutfit>,
}

impl Character {
    pub fn is_complete(&self) -> bool {
        self.outfits.iter().all(CharacterOutfit::has_active_sheet)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CharacterBook {
    #[serde(default)]
    pub engine: CharacterEngine,
    #[serde(default = "default_style")]
    pub style: String,
    #[serde(default)]
    pub characters: Vec<Character>,
    #[serde(default)]
    pub seq: i64,
}

impl Default for CharacterBook {
    fn default() -> Self {
        Self {
            engine: CharacterEngine::default(),
            style: default_style(),
            characters: Vec::new(),
            seq: 0,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum SheetImportSource {
    File {
        path: String,
    },
    Library {
        #[serde(rename = "imageId")]
        image_id: i64,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetImportRequest {
    pub project_id: i64,
    pub character_id: String,
    pub outfit_id: String,
    pub source: SheetImportSource,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CharacterSheetTask {
    pub key: String,
    pub character_id: String,
    pub outfit_id: String,
    pub engine: CharacterEngine,
    pub prompt: String,
    #[serde(default)]
    pub reference_path: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CharacterRunParams {
    #[serde(default)]
    pub sheets: Vec<CharacterSheetTask>,
}
