use crate::features::settings::prompts::models::PromptDefault;

const DEFAULT_BODIES: [(&str, &str); 7] = [
    (
        "storyboard.sheet",
        include_str!("templates/storyboard.sheet.md"),
    ),
    (
        "storyboard.hifi",
        include_str!("templates/storyboard.hifi.md"),
    ),
    (
        "lookbook.character.base",
        include_str!("templates/lookbook.character.base.md"),
    ),
    (
        "lookbook.character.outfit",
        include_str!("templates/lookbook.character.outfit.md"),
    ),
    (
        "lookbook.location.base",
        include_str!("templates/lookbook.location.base.md"),
    ),
    (
        "lookbook.location.variant",
        include_str!("templates/lookbook.location.variant.md"),
    ),
    (
        "lookbook.artifact",
        include_str!("templates/lookbook.artifact.md"),
    ),
];

pub fn default_prompts() -> Vec<PromptDefault> {
    DEFAULT_BODIES
        .iter()
        .map(|(kind, body)| PromptDefault {
            kind: kind.to_string(),
            body: normalized(body),
        })
        .collect()
}

pub fn default_body(kind: &str) -> Option<String> {
    DEFAULT_BODIES
        .iter()
        .find(|(candidate, _)| *candidate == kind)
        .map(|(_, body)| normalized(body))
}

fn normalized(body: &str) -> String {
    body.trim_end().replace("\r\n", "\n")
}
