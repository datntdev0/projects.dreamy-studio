use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use crate::features::production::storybook::models::Beat;
use std::collections::BTreeMap;
use std::path::Path;

pub const BEAT_SHOTS: [&str; 5] = ["wide", "medium", "close", "extreme-close", "over-shoulder"];
pub const MAX_BEAT_CHARACTERS: usize = 3;
pub const DEFAULT_BEAT_SECONDS: u32 = 8;
const SCENE_PREFIX: &str = "bk";
const CHAPTER_KEY: usize = 12;

pub struct BeatLook<'a> {
    pub entry: &'a LookbookEntry,
    pub variant: Option<&'a LookbookVariant>,
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct OutfitGaps {
    pub unchosen: Vec<String>,
    pub missing: Vec<String>,
}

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

pub fn has_outfit(entry: &LookbookEntry) -> bool {
    entry.variants.iter().any(|variant| !variant.base)
}

pub fn base_variant(entry: &LookbookEntry) -> Option<&LookbookVariant> {
    entry
        .variants
        .iter()
        .find(|variant| variant.base)
        .or_else(|| entry.variants.first())
}

pub fn chosen_variant<'a>(
    entry: &'a LookbookEntry,
    variants: &BTreeMap<String, String>,
) -> Option<&'a LookbookVariant> {
    variants
        .get(&entry.id)
        .and_then(|id| entry.variants.iter().find(|variant| &variant.id == id))
        .or_else(|| base_variant(entry))
}

pub fn look_of<'a>(entry: &'a LookbookEntry, beat: &Beat) -> BeatLook<'a> {
    BeatLook {
        entry,
        variant: chosen_variant(entry, &beat.variants),
    }
}

pub fn beat_cast_looks<'a>(book: &'a LookbookBook, beat: &Beat) -> Vec<BeatLook<'a>> {
    beat_characters(book, beat)
        .into_iter()
        .map(|entry| look_of(entry, beat))
        .collect()
}

pub fn beat_place_look<'a>(book: &'a LookbookBook, beat: &Beat) -> Option<BeatLook<'a>> {
    beat_location(book, beat).map(|entry| look_of(entry, beat))
}

pub fn beat_variants(book: &LookbookBook, beat: &Beat) -> BTreeMap<String, String> {
    beat_cast_looks(book, beat)
        .into_iter()
        .chain(beat_place_look(book, beat))
        .filter_map(|look| Some((look.entry.id.clone(), look.variant?.id.clone())))
        .collect()
}

pub fn foreign_variants(
    variants: &BTreeMap<String, String>,
    lookbook: &[LookbookEntry],
) -> Vec<String> {
    variants
        .iter()
        .filter(|(entry_id, variant_id)| !owns_variant(lookbook, entry_id, variant_id))
        .map(|(entry_id, variant_id)| format!("{entry_id}={variant_id}"))
        .collect()
}

pub fn outfit_gaps(
    lookbook: &[LookbookEntry],
    characters: &[String],
    variants: &BTreeMap<String, String>,
) -> OutfitGaps {
    let mut gaps = OutfitGaps::default();
    for entry in characters
        .iter()
        .filter_map(|id| lookbook.iter().find(|entry| &entry.id == id))
        .filter(|entry| entry.kind == LookbookKind::Character)
        .filter(|entry| chosen_variant(entry, variants).is_none_or(|variant| variant.base))
    {
        let names = if has_outfit(entry) {
            &mut gaps.unchosen
        } else {
            &mut gaps.missing
        };
        names.push(entry.name.clone());
    }
    gaps
}

pub fn look_text(look: &BeatLook) -> String {
    let base = format!("{}: {}", look.entry.name, look.entry.description.trim());
    match look.variant {
        Some(variant) if !variant.base && !variant.description.trim().is_empty() => format!(
            "{base}; look \"{}\": {}",
            variant.name.trim(),
            variant.description.trim()
        ),
        _ => base,
    }
}

pub fn look_image(look: &BeatLook) -> Option<String> {
    look.variant
        .and_then(variant_image)
        .or_else(|| entry_image(look.entry))
}

pub fn entry_image(entry: &LookbookEntry) -> Option<String> {
    let mut variants: Vec<&LookbookVariant> = entry.variants.iter().collect();
    variants.sort_by_key(|variant| !variant.base);
    variants.into_iter().find_map(variant_image)
}

fn owns_variant(lookbook: &[LookbookEntry], entry_id: &str, variant_id: &str) -> bool {
    lookbook.iter().any(|entry| {
        entry.id == entry_id
            && entry
                .variants
                .iter()
                .any(|variant| variant.id == variant_id)
    })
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

#[cfg(test)]
#[path = "../../../../test/features/production/storybook/rules.test.rs"]
mod tests;
