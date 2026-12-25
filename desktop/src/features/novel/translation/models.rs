use crate::models::error::AppError;
use crate::models::error::BaseErrorCode;
use crate::models::error::Error;
use crate::models::error::error_codes;
use serde::Deserialize;
use serde::Serialize;
use std::collections::BTreeMap;
use std::str::FromStr;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum TranslationTarget {
    Vi,
    En,
}

impl TranslationTarget {
    pub const ALL: [Self; 2] = [Self::Vi, Self::En];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Vi => "VI",
            Self::En => "EN",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value.trim().to_ascii_uppercase().as_str() {
            "VI" => Some(Self::Vi),
            "EN" => Some(Self::En),
            _ => None,
        }
    }

    pub fn dir_name(self) -> &'static str {
        match self {
            Self::Vi => "vi",
            Self::En => "en",
        }
    }
}

impl FromStr for TranslationTarget {
    type Err = ();

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        Self::parse(value).ok_or(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DictEntry {
    pub id: i64,
    pub src: String,
    pub dst: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub note: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DictInput {
    pub src: String,
    pub dst: String,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default)]
    pub note: String,
}

impl DictInput {
    pub fn trimmed(self) -> Self {
        Self {
            src: self.src.trim().to_string(),
            dst: self.dst.trim().to_string(),
            kind: self.kind,
            note: self.note.trim().to_string(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DictTerm {
    pub src: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub excluded: bool,
    pub translations: BTreeMap<&'static str, TermTranslation>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TermTranslation {
    pub id: i64,
    pub dst: String,
    pub note: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TermPassage {
    pub chapter_id: String,
    pub seq: i64,
    pub n: usize,
    pub text: String,
    pub translation: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct DictChanges {
    pub entries: Vec<DictInput>,
    pub removed: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DictPatch {
    #[serde(default)]
    pub src: Option<String>,
    #[serde(default)]
    pub dst: Option<String>,
    #[serde(default, rename = "type")]
    pub kind: Option<String>,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterFile {
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub paragraphs: Vec<TranslatedParagraph>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslatedParagraph {
    #[serde(alias = "orignalHashcheck")]
    pub original_hashcheck: String,
    pub text: String,
    #[serde(default)]
    pub note: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub dismissed: Vec<DismissedEntry>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DismissedEntry {
    pub entry_id: i64,
    pub check: String,
}

error_codes! {
    pub enum TranslationErrorCode {
        DictionaryDuplicate => "dictionary_duplicate",
    }
}

pub type TranslationError = Error<TranslationErrorCode>;
pub type TranslationResult<T> = Result<T, TranslationError>;

impl From<TranslationError> for AppError {
    fn from(source: TranslationError) -> Self {
        source.recode(BaseErrorCode::Io)
    }
}
