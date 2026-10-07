use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use crate::features::production::storybook::models::Beat;
use std::path::Path;

const SCENE_PREFIX: &str = "bk";
const CHAPTER_KEY: usize = 12;

pub fn scene_id(chapter_id: &str, no: u32) -> String {
    let key: String = chapter_id.chars().take(CHAPTER_KEY).collect();
    format!("{SCENE_PREFIX}{key}b{no}")
}

pub fn has_image(beat: &Beat) -> bool {
    beat.image
        .as_deref()
        .is_some_and(|path| Path::new(path).is_file())
}

pub fn find_entry<'a>(book: &'a LookbookBook, key: &str) -> Option<&'a LookbookEntry> {
    book.entries
        .iter()
        .find(|entry| entry.id == key)
        .or_else(|| {
            book.entries
                .iter()
                .find(|entry| entry.name.eq_ignore_ascii_case(key))
        })
}

pub fn beat_characters<'a>(book: &'a LookbookBook, beat: &Beat) -> Vec<&'a LookbookEntry> {
    beat.characters
        .iter()
        .filter_map(|key| find_entry(book, key))
        .collect()
}

pub fn beat_location<'a>(book: &'a LookbookBook, beat: &Beat) -> Option<&'a LookbookEntry> {
    find_entry(book, beat.location.as_deref()?)
}

pub fn entry_text(entry: &LookbookEntry) -> String {
    format!("{}: {}", entry.name, entry.description.trim())
}

pub fn entry_image(entry: &LookbookEntry) -> Option<String> {
    let mut variants: Vec<&LookbookVariant> = entry.variants.iter().collect();
    variants.sort_by_key(|variant| !variant.base);
    variants.into_iter().find_map(variant_image)
}

fn variant_image(variant: &LookbookVariant) -> Option<String> {
    let version = variant
        .active
        .and_then(|active| variant.versions.iter().find(|version| version.no == active))
        .or_else(|| variant.versions.last())?;
    Path::new(&version.path)
        .is_file()
        .then(|| version.path.clone())
}
