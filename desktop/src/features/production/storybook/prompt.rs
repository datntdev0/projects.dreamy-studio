use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::production::storybook::models::Beat;
use crate::features::production::storybook::rules::beat_characters;
use crate::features::production::storybook::rules::beat_location;
use crate::features::production::storybook::rules::entry_image;
use crate::features::production::storybook::rules::entry_text;

const MAX_REFERENCES: usize = 3;
const PROMPT_SUFFIX: &str = "One single cinematic 16:9 storybook frame showing one moment, not a comic page: no panels, no split screen, no collage, no inset pictures, each character appears once. Consistent character designs, no text, no letters, no watermark.";

pub fn beat_prompt(book: &LookbookBook, style: &str, beat: &Beat) -> String {
    let mut parts = vec![style.to_string(), beat.prompt.trim().to_string()];
    let cast = beat_characters(book, beat);
    if !cast.is_empty() {
        let described: Vec<String> = cast.iter().map(|entry| entry_text(entry)).collect();
        parts.push(format!("Characters: {}", described.join("; ")));
    }
    if let Some(place) = beat_location(book, beat) {
        parts.push(format!("Setting: {}", entry_text(place)));
    }
    parts.push(format!("Shot: {}", beat.shot));
    parts.push(PROMPT_SUFFIX.to_string());
    parts
        .into_iter()
        .map(|part| part.trim().trim_end_matches('.').to_string())
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(". ")
        + "."
}

pub fn beat_references(book: &LookbookBook, beat: &Beat) -> Vec<String> {
    let mut references: Vec<String> = beat_characters(book, beat)
        .into_iter()
        .chain(beat_location(book, beat))
        .filter_map(entry_image)
        .collect();
    references.dedup();
    references.truncate(MAX_REFERENCES);
    if references.is_empty() {
        references.extend(book.entries.iter().find_map(entry_image));
    }
    references
}
