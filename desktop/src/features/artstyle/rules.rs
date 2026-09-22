use crate::features::artstyle::models::ArtRecipe;
use crate::features::artstyle::models::ArtRecipeKind;
use crate::features::artstyle::models::ArtStyle;
use crate::features::project::models::ProjectError;
use crate::features::project::models::ProjectResult;
use crate::features::scripting::files::is_safe_id;
use std::collections::BTreeMap;
use std::collections::HashSet;

pub const NAME_MAX: usize = 60;
const DESCRIPTION_MAX: usize = 2_000;
const TAG_MAX: usize = 40;
const TAGS_MAX: usize = 20;
const INSTRUCTION_MAX: usize = 8_000;
const FRAME_MAX: usize = 2_000;
const INPUT_VALUE_MAX: usize = 4_000;
const AVOID_LABEL: &str = "Avoid:";
const FENCE: &str = "```";

const SHEET_VARIABLES: [&str; 6] = ["name", "role", "gender", "age", "occupation", "appearance"];
const OUTFIT_VARIABLES: [&str; 5] = ["name", "gender", "age", "appearance", "outfit"];
const ARTIFACT_VARIABLES: [&str; 3] = ["name", "appearance", "meaning"];

pub fn variables(kind: ArtRecipeKind) -> &'static [&'static str] {
    match kind {
        ArtRecipeKind::Sheet => &SHEET_VARIABLES,
        ArtRecipeKind::Outfit => &OUTFIT_VARIABLES,
        ArtRecipeKind::Artifact => &ARTIFACT_VARIABLES,
    }
}

pub fn recipe_of(style: &ArtStyle, kind: ArtRecipeKind) -> Option<&ArtRecipe> {
    style.recipes.iter().find(|recipe| recipe.kind == kind)
}

pub fn require_valid_style(style: &ArtStyle) -> ProjectResult<()> {
    if !is_safe_id(&style.id) {
        return Err(ProjectError::invalid("art style id is malformed"));
    }
    let name = style.name.trim();
    if name.is_empty() || name.chars().count() > NAME_MAX {
        return Err(ProjectError::invalid(format!(
            "art style name must have 1 to {NAME_MAX} characters"
        )));
    }
    require_length("description", &style.description, DESCRIPTION_MAX)?;
    require_valid_tags(&style.tags)?;
    require_valid_recipes(&style.recipes)
}

fn require_valid_tags(tags: &[String]) -> ProjectResult<()> {
    if tags.len() > TAGS_MAX {
        return Err(ProjectError::invalid(format!(
            "an art style has at most {TAGS_MAX} tags"
        )));
    }
    tags.iter()
        .try_for_each(|tag| require_length("tag", tag, TAG_MAX))
}

fn require_valid_recipes(recipes: &[ArtRecipe]) -> ProjectResult<()> {
    let mut kinds = HashSet::new();
    for recipe in recipes {
        if !kinds.insert(recipe.kind) {
            return Err(ProjectError::invalid(format!(
                "art style has two {} recipes",
                recipe.kind.as_str()
            )));
        }
        require_length("instruction", &recipe.instruction, INSTRUCTION_MAX)?;
        require_length("prefix", &recipe.prefix, FRAME_MAX)?;
        require_length("suffix", &recipe.suffix, FRAME_MAX)?;
        require_length("negative prompt", &recipe.negative, FRAME_MAX)?;
    }
    Ok(())
}

fn require_length(label: &str, value: &str, max: usize) -> ProjectResult<()> {
    if value.chars().count() > max {
        return Err(ProjectError::invalid(format!(
            "{label} is longer than {max} characters"
        )));
    }
    Ok(())
}

pub fn require_valid_input(
    kind: ArtRecipeKind,
    input: &BTreeMap<String, String>,
) -> ProjectResult<()> {
    let allowed = variables(kind);
    for (name, value) in input {
        if !allowed.contains(&name.as_str()) {
            return Err(ProjectError::invalid(format!(
                "{name} is not an input of {} recipes",
                kind.as_str()
            )));
        }
        require_length(name, value, INPUT_VALUE_MAX)?;
    }
    Ok(())
}

pub fn normalized(mut style: ArtStyle) -> ArtStyle {
    style.name = style.name.trim().to_string();
    style.description = style.description.trim().to_string();
    style.tags = unique_tags(&style.tags);
    style
}

fn unique_tags(tags: &[String]) -> Vec<String> {
    let mut seen = HashSet::new();
    tags.iter()
        .map(|tag| tag.trim().to_lowercase())
        .filter(|tag| !tag.is_empty() && seen.insert(tag.clone()))
        .collect()
}

pub fn substitute(text: &str, input: &BTreeMap<String, String>) -> String {
    input
        .iter()
        .fold(text.to_string(), |result, (name, value)| {
            result.replace(&format!("{{{{{name}}}}}"), value_or_unknown(value))
        })
}

pub fn value_or_unknown(value: &str) -> &str {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        "(unknown)"
    } else {
        trimmed
    }
}

pub fn compose_prompt(recipe: &ArtRecipe, body: &str) -> String {
    let negative = recipe.negative.trim();
    let avoid = if negative.is_empty() {
        String::new()
    } else {
        format!("{AVOID_LABEL} {negative}")
    };
    [
        recipe.prefix.as_str(),
        body,
        recipe.suffix.as_str(),
        avoid.as_str(),
    ]
    .iter()
    .map(|part| part.trim().trim_end_matches(is_joint))
    .filter(|part| !part.is_empty())
    .collect::<Vec<_>>()
    .join(", ")
}

fn is_joint(c: char) -> bool {
    matches!(c, ',' | '.' | ';') || c.is_whitespace()
}

pub fn reply_lines(text: &str) -> Vec<&str> {
    text.lines()
        .filter(|line| !line.trim_start().starts_with(FENCE))
        .collect()
}

pub fn clean_reply(text: &str) -> String {
    let joined = reply_lines(text).join(" ");
    let collapsed = joined.split_whitespace().collect::<Vec<_>>().join(" ");
    collapsed
        .trim_matches(|c: char| c == '"' || c == '\'' || c.is_whitespace())
        .to_string()
}
