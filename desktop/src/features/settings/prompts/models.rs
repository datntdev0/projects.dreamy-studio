use serde::Deserialize;
use serde::Serialize;
use std::collections::BTreeMap;

pub const PROMPTS_FORMAT: &str = "dreamy-prompts";
pub const PROMPTS_VERSION: u32 = 1;

fn prompts_format() -> String {
    PROMPTS_FORMAT.to_string()
}

fn prompts_version() -> u32 {
    PROMPTS_VERSION
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptTemplate {
    pub id: String,
    pub kind: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub body: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptStyle {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub avoid: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptTemplatesFile {
    #[serde(default = "prompts_format")]
    pub format: String,
    #[serde(default = "prompts_version")]
    pub version: u32,
    #[serde(default)]
    pub templates: Vec<PromptTemplate>,
    #[serde(default)]
    pub active: BTreeMap<String, String>,
    #[serde(default)]
    pub styles: Vec<PromptStyle>,
}

impl Default for PromptTemplatesFile {
    fn default() -> Self {
        Self {
            format: prompts_format(),
            version: prompts_version(),
            templates: Vec::new(),
            active: BTreeMap::new(),
            styles: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptDefault {
    pub kind: String,
    pub body: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptStyleDef {
    pub id: String,
    pub text: String,
    pub avoid: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptBuiltinStyles {
    pub default_id: String,
    pub styles: Vec<PromptStyleDef>,
}
