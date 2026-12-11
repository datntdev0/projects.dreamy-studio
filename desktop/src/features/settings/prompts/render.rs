use crate::features::settings::prompts::defaults::default_body;
use crate::features::settings::prompts::models::PromptTemplatesFile;
use crate::features::settings::prompts::service::PromptWorkspace;
use crate::models::error::AppResult;
use std::collections::BTreeMap;

const OPEN: &str = "{{";
const CLOSE: &str = "}}";

pub type PromptValues = BTreeMap<&'static str, String>;

pub fn render_prompt(
    prompts: &PromptWorkspace,
    kind: &str,
    values: &PromptValues,
) -> AppResult<String> {
    let file = prompts.get()?;
    let body = active_body(&file, kind);
    Ok(interpolate(&body, values).trim().to_string())
}

fn active_body(file: &PromptTemplatesFile, kind: &str) -> String {
    file.active
        .get(kind)
        .and_then(|id| {
            file.templates
                .iter()
                .find(|template| template.kind == kind && &template.id == id)
        })
        .map(|template| template.body.clone())
        .or_else(|| default_body(kind))
        .unwrap_or_default()
}

fn interpolate(body: &str, values: &PromptValues) -> String {
    let mut text = String::with_capacity(body.len());
    let mut rest = body;
    while let Some(start) = rest.find(OPEN) {
        text.push_str(&rest[..start]);
        let after = &rest[start + OPEN.len()..];
        match placeholder(after, values) {
            Some((value, used)) => {
                text.push_str(value);
                rest = &after[used..];
            }
            None => {
                text.push_str(OPEN);
                rest = after;
            }
        }
    }
    text.push_str(rest);
    text
}

fn placeholder<'a>(after: &str, values: &'a PromptValues) -> Option<(&'a str, usize)> {
    let end = after.find(CLOSE)?;
    let key = after[..end].trim();
    let value = values.get(key).filter(|_| is_variable(key))?;
    Some((value.as_str(), end + CLOSE.len()))
}

fn is_variable(key: &str) -> bool {
    !key.is_empty()
        && key
            .chars()
            .all(|letter| letter.is_ascii_alphanumeric() || letter == '_' || letter == '.')
}
