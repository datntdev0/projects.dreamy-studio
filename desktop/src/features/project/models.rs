use crate::features::novel::translation::models::TranslationError;
use crate::models::error::AppError;
use crate::models::error::BaseErrorCode;
use crate::models::error::Error;
use crate::models::error::error_codes;
use serde::Deserialize;
use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSummary {
    pub id: i64,
    pub name: String,
    pub folder: String,
    pub template: String,
    pub description: String,
    pub art_style: String,
    pub novel_id: Option<i64>,
    pub novel_missing: bool,
    pub src_kind: Option<String>,
    pub src_lang: Option<String>,
    pub archived: bool,
    pub modules: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
    pub opened_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectInput {
    pub name: String,
    pub template: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub art_style: String,
    #[serde(default)]
    pub novel_id: Option<i64>,
    #[serde(default)]
    pub src_kind: Option<String>,
    #[serde(default)]
    pub src_lang: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectPatch {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub art_style: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectModuleDef {
    pub id: &'static str,
    pub stage: &'static str,
    pub icon: &'static str,
    pub implemented: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectTemplateDef {
    pub id: &'static str,
    pub icon: &'static str,
    pub modules: &'static [&'static str],
    pub enabled: bool,
    pub requires_novel: bool,
    pub uses_novel: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectCatalog {
    pub modules: Vec<ProjectModuleDef>,
    pub templates: Vec<ProjectTemplateDef>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectModuleState {
    pub id: String,
    pub state: String,
    pub done: usize,
    pub total: usize,
    pub note: String,
}

impl ProjectModuleState {
    pub fn idle(id: &str, total: usize) -> Self {
        Self {
            id: id.to_string(),
            state: "idle".to_string(),
            done: 0,
            total,
            note: String::new(),
        }
    }
}

error_codes! {
    pub enum ProjectErrorCode {
        NovelNotFound => "novel_not_found",
        CoverInvalid => "cover_invalid",
        CoverTooLarge => "cover_too_large",
    }
}

pub type ProjectError = Error<ProjectErrorCode>;
pub type ProjectResult<T> = Result<T, ProjectError>;

impl From<TranslationError> for ProjectError {
    fn from(source: TranslationError) -> Self {
        source.recode(BaseErrorCode::Io)
    }
}

impl From<ProjectError> for AppError {
    fn from(source: ProjectError) -> Self {
        let fallback = match source.code {
            ProjectErrorCode::NovelNotFound => BaseErrorCode::NotFound,
            _ => BaseErrorCode::InvalidInput,
        };
        source.recode(fallback)
    }
}

impl From<AppError> for ProjectError {
    fn from(source: AppError) -> Self {
        source.recode(BaseErrorCode::Io)
    }
}
