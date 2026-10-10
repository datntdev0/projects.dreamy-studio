use crate::features::pipeline::jobs::image::ImageEngine;
use chrono::SecondsFormat;
use chrono::Utc;
use serde::Deserialize;
use serde::Serialize;
use std::path::Path;

pub const LOOKBOOK_FORMAT: &str = "dreamy-lookbook";
pub const LOOKBOOK_VERSION: u32 = 1;

fn lookbook_format() -> String {
    LOOKBOOK_FORMAT.to_string()
}

fn lookbook_version() -> u32 {
    LOOKBOOK_VERSION
}

#[derive(
    Debug, Clone, Copy, Default, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize,
)]
#[serde(rename_all = "lowercase")]
pub enum LookbookKind {
    #[default]
    Character,
    Location,
    Artifact,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LookbookSource {
    Generated,
    Uploaded,
    Library,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LookbookGroup {
    pub id: String,
    #[serde(default)]
    pub kind: LookbookKind,
    #[serde(default)]
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LookbookVersion {
    pub no: i64,
    pub path: String,
    #[serde(default)]
    pub at: String,
    pub source: LookbookSource,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LookbookVariant {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub base: bool,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub prompt: String,
    #[serde(default)]
    pub active: Option<i64>,
    #[serde(default)]
    pub versions: Vec<LookbookVersion>,
}

impl LookbookVariant {
    pub fn has_version(&self) -> bool {
        !self.versions.is_empty()
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LookbookEntry {
    pub id: String,
    #[serde(default)]
    pub kind: LookbookKind,
    #[serde(default)]
    pub kb_id: Option<String>,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub group_id: Option<String>,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub variants: Vec<LookbookVariant>,
    #[serde(default)]
    pub chapters: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LookbookBook {
    #[serde(default)]
    pub engine: ImageEngine,
    #[serde(default)]
    pub groups: Vec<LookbookGroup>,
    #[serde(default)]
    pub entries: Vec<LookbookEntry>,
    #[serde(default)]
    pub seq: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LookbookFile {
    #[serde(default = "lookbook_format")]
    pub format: String,
    #[serde(default = "lookbook_version")]
    pub version: u32,
    #[serde(flatten)]
    pub book: LookbookBook,
}

impl From<LookbookBook> for LookbookFile {
    fn from(book: LookbookBook) -> Self {
        Self {
            format: lookbook_format(),
            version: lookbook_version(),
            book,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LookbookImage {
    pub path: String,
    pub at: String,
    pub source: LookbookSource,
}

impl LookbookImage {
    pub fn new(path: &Path, source: LookbookSource) -> Self {
        Self {
            path: path.to_string_lossy().into_owned(),
            at: Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true),
            source,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LookbookRandomRequest {
    pub project_id: i64,
    pub entry_id: String,
    pub variant_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LookbookGenerateRequest {
    pub project_id: i64,
    pub entry_id: String,
    pub variant_id: String,
    pub engine: ImageEngine,
    pub prompt: String,
    #[serde(default)]
    pub reference_path: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum LookbookImportSource {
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
pub struct LookbookImportRequest {
    pub project_id: i64,
    pub entry_id: String,
    pub variant_id: String,
    pub source: LookbookImportSource,
}
