use crate::features::project::models::ProjectError;
use crate::features::project::models::ProjectResult;

const LOOKBOOK_MODULE: &str = "lookbook";
const LEGACY_CHARACTER_MODULE: &str = "character";

pub const MODULES: [&str; 7] = [
    "scripting",
    "world",
    "storyboard",
    "lookbook",
    "audiobook",
    "canvas",
    "video",
];

const AUDIOBOOK_MODULES: [&str; 2] = ["scripting", "audiobook"];
const FILMSERIES_MODULES: [&str; 6] = [
    "scripting",
    "world",
    "storyboard",
    "lookbook",
    "canvas",
    "video",
];

const STORYBOOK_MODULES: [&str; 3] = ["scripting", "storyboard", "lookbook"];

pub fn template_modules(template: &str) -> &'static [&'static str] {
    match template {
        "audiobook" => &AUDIOBOOK_MODULES,
        "filmseries" => &FILMSERIES_MODULES,
        "storybook" => &STORYBOOK_MODULES,
        _ => &[],
    }
}

pub fn effective_modules(template: &str, extra: &[String]) -> Vec<String> {
    let required = template_modules(template);
    MODULES
        .iter()
        .filter(|id| required.contains(id) || extra.iter().any(|value| value == *id))
        .map(|id| (*id).to_string())
        .collect()
}

pub fn extra_modules(template: &str, requested: &[String]) -> ProjectResult<Vec<String>> {
    if let Some(unknown) = requested
        .iter()
        .find(|value| !MODULES.contains(&value.as_str()))
    {
        return Err(ProjectError::invalid(format!("unknown module {unknown}")));
    }
    let required = template_modules(template);
    Ok(MODULES
        .iter()
        .filter(|id| !required.contains(id) && requested.iter().any(|value| value == *id))
        .map(|id| (*id).to_string())
        .collect())
}

fn migrate_legacy_module(id: String) -> String {
    if id == LEGACY_CHARACTER_MODULE {
        LOOKBOOK_MODULE.to_string()
    } else {
        id
    }
}

pub fn decode_modules(raw: &str) -> Vec<String> {
    let stored: Vec<String> = serde_json::from_str(raw).unwrap_or_default();
    let mut modules: Vec<String> = Vec::with_capacity(stored.len());
    for id in stored.into_iter().map(migrate_legacy_module) {
        if !modules.contains(&id) {
            modules.push(id);
        }
    }
    modules
}

pub fn encode_modules(modules: &[String]) -> String {
    serde_json::to_string(modules).unwrap_or_else(|_| "[]".to_string())
}
