use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use crate::features::settings::prompts::render::PromptValues;
use crate::features::settings::prompts::render::render_prompt;
use crate::features::settings::prompts::service::PromptWorkspace;
use crate::features::settings::prompts::styles::ResolvedStyle;
use crate::models::error::AppResult;

pub fn variant_prompt(
    prompts: &PromptWorkspace,
    style: &ResolvedStyle,
    book: &LookbookBook,
    entry: &LookbookEntry,
    variant: &LookbookVariant,
) -> AppResult<String> {
    let values = prompt_values(style, book, entry, variant);
    render_prompt(prompts, prompt_kind(entry.kind, variant.base), &values)
}

fn prompt_kind(kind: LookbookKind, base: bool) -> &'static str {
    match (kind, base) {
        (LookbookKind::Character, true) => "lookbook.character.base",
        (LookbookKind::Character, false) => "lookbook.character.outfit",
        (LookbookKind::Location, true) => "lookbook.location.base",
        (LookbookKind::Location, false) => "lookbook.location.variant",
        (LookbookKind::Artifact, _) => "lookbook.artifact",
    }
}

fn prompt_values(
    style: &ResolvedStyle,
    book: &LookbookBook,
    entry: &LookbookEntry,
    variant: &LookbookVariant,
) -> PromptValues {
    let group = book
        .groups
        .iter()
        .find(|group| entry.group_id.as_ref() == Some(&group.id))
        .map_or("", |group| group.name.as_str());
    let avoid = if style.avoid.is_empty() {
        String::new()
    } else {
        format!(", {}", style.avoid)
    };
    PromptValues::from([
        ("style", style.text.clone()),
        ("style.avoid", avoid),
        ("entry.name", entry.name.clone()),
        ("entry.description", entry.description.trim().to_string()),
        ("entry.group", group.to_string()),
        ("variant.name", variant.name.clone()),
        (
            "variant.description",
            variant.description.trim().to_string(),
        ),
    ])
}
