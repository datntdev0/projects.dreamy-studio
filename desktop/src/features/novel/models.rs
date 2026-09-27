use crate::models::error::Error;
use crate::models::error::error_codes;
use serde::Deserialize;
use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NovelSummary {
    pub id: i64,
    pub title: String,
    pub name: String,
    pub author: String,
    pub lang: String,
    pub description: String,
    pub origin: String,
    pub created_at: String,
    pub updated_at: String,
    pub chapter_count: i64,
    pub word_count: i64,
    pub translated: BTreeMap<String, usize>,
    pub analyzed: BTreeMap<String, usize>,
    pub tags: Vec<String>,
}

impl NovelSummary {
    pub fn display_name(&self) -> &str {
        let name = self.name.trim();
        if name.is_empty() { &self.title } else { name }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NovelInput {
    pub title: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub author: String,
    pub lang: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NovelPatch {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub author: Option<String>,
    #[serde(default)]
    pub lang: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub tags: Option<Vec<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterRow {
    pub id: String,
    pub novel_id: i64,
    pub seq: i64,
    pub title: String,
    pub word_count: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ParagraphRow {
    pub n: usize,
    pub text: String,
    pub hashcheck: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub n: usize,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterMatch {
    pub chapter_id: String,
    pub seq: i64,
    pub title: String,
    pub title_match: bool,
    pub hits: Vec<SearchHit>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Paragraph {
    pub text: String,
    pub hashcheck: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageSummary {
    pub title: String,
    pub name: String,
    pub author: String,
    pub lang: String,
    pub description: String,
    pub tags: Vec<String>,
    pub chapter_count: usize,
    pub word_count: i64,
    pub has_cover: bool,
    pub cover: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportSummary {
    pub path: String,
    pub chapter_count: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum InspectStep {
    Format,
    Open,
    Manifest,
    Chapters,
    List,
    Cover,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum InspectStatus {
    Running,
    Ok,
    Warn,
    Fail,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct InspectEvent {
    pub step: InspectStep,
    pub status: InspectStatus,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

impl InspectEvent {
    pub fn new(step: InspectStep, status: InspectStatus, detail: Option<String>) -> Self {
        Self {
            step,
            status,
            detail,
        }
    }
}

pub trait InspectSink {
    fn emit(&self, event: InspectEvent);
}

impl<F: Fn(InspectEvent)> InspectSink for F {
    fn emit(&self, event: InspectEvent) {
        self(event)
    }
}

pub struct NullSink;

impl InspectSink for NullSink {
    fn emit(&self, _event: InspectEvent) {}
}

error_codes! {
    pub enum NovelErrorCode {
        TagLimit => "tag_limit",
        CoverInvalid => "cover_invalid",
        CoverTooLarge => "cover_too_large",
        ChapterFileMissing => "chapter_file_missing",
        ParagraphOutOfRange => "paragraph_out_of_range",
        PackageFormat => "package_format",
        PackageOpen => "package_open",
        PackageManifest => "package_manifest",
        PackageChapters => "package_chapters",
        PackageLimit => "package_limit",
    }
}

pub type NovelError = Error<NovelErrorCode>;
pub type NovelResult<T> = Result<T, NovelError>;
