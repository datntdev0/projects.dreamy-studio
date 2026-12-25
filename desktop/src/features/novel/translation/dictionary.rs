use crate::features::novel::files::write_atomic;
use crate::features::novel::translation::files::TranslationFiles;
use crate::features::novel::translation::files::encode_error;
use crate::features::novel::translation::files::invalid_file;
use crate::features::novel::translation::models::DictChanges;
use crate::features::novel::translation::models::DictEntry;
use crate::features::novel::translation::models::DictInput;
use crate::features::novel::translation::models::DictTerm;
use crate::features::novel::translation::models::TermTranslation;
use crate::features::novel::translation::models::TranslationError;
use crate::features::novel::translation::models::TranslationErrorCode;
use crate::features::novel::translation::models::TranslationResult;
use crate::features::novel::translation::models::TranslationTarget;
use crate::shared::files::read_if_exists;
use crate::shared::files::remove_if_exists;
use serde::Deserialize;
use serde::Serialize;
use std::collections::BTreeMap;
use std::collections::HashMap;
use std::fs;
use std::ops::Not;
use std::path::Path;
use std::path::PathBuf;

const DICTIONARY_FILE: &str = "dictionary.jsonl";

type Shelf = (TranslationTarget, Vec<StoredEntry>);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredEntry {
    #[serde(flatten)]
    entry: DictEntry,
    #[serde(default, skip_serializing_if = "Not::not")]
    excluded: bool,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Clone)]
pub struct DictionaryFiles {
    root: PathBuf,
}

impl DictionaryFiles {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }

    pub fn apply(
        &self,
        novel_id: i64,
        target: TranslationTarget,
        changes: &DictChanges,
        now: &str,
    ) -> TranslationResult<()> {
        self.edit(novel_id, |shelves| {
            for (_, stored) in shelves.iter_mut() {
                stored.retain(|item| !changes.removed.contains(&item.entry.src));
            }
            for input in &changes.entries {
                if !is_excluded(shelves, &input.src) {
                    put(shelves, target, input, now);
                }
            }
            Ok(())
        })
    }

    pub fn clear(&self, novel_id: i64) -> TranslationResult<()> {
        for target in TranslationTarget::ALL {
            remove_if_exists(&self.path(novel_id, target))?;
        }
        Ok(())
    }

    pub fn delete(&self, novel_id: i64, id: i64) -> TranslationResult<bool> {
        let Some((_, entry)) = self.find(novel_id, id)? else {
            return Ok(false);
        };
        self.edit(novel_id, |shelves| {
            for (_, stored) in shelves.iter_mut() {
                stored.retain(|item| item.entry.src != entry.src);
            }
            Ok(true)
        })
    }

    pub fn exclude(
        &self,
        novel_id: i64,
        target: TranslationTarget,
        input: &DictInput,
        now: &str,
    ) -> TranslationResult<()> {
        self.edit(novel_id, |shelves| {
            if entries_of(shelves, &input.src).next().is_none() {
                put(shelves, target, input, now);
            }
            mark(shelves, &input.src, true, now);
            Ok(())
        })
    }

    pub fn find(
        &self,
        novel_id: i64,
        id: i64,
    ) -> TranslationResult<Option<(TranslationTarget, DictEntry)>> {
        for (target, stored) in self.shelves(novel_id)? {
            if let Some(item) = stored.into_iter().find(|item| item.entry.id == id) {
                return Ok(Some((target, item.entry)));
            }
        }
        Ok(None)
    }

    pub fn insert(
        &self,
        novel_id: i64,
        target: TranslationTarget,
        input: &DictInput,
        now: &str,
    ) -> TranslationResult<DictEntry> {
        self.edit(novel_id, |shelves| {
            let taken = shelves
                .iter()
                .filter(|(owner, _)| *owner == target)
                .flat_map(|(_, stored)| stored)
                .any(|item| item.entry.src == input.src && !item.excluded);
            if taken {
                return Err(duplicate());
            }
            let entry = put(shelves, target, input, now);
            mark(shelves, &input.src, false, now);
            Ok(entry)
        })
    }

    pub fn list(
        &self,
        novel_id: i64,
        target: TranslationTarget,
    ) -> TranslationResult<Vec<DictEntry>> {
        let mut entries: Vec<DictEntry> = self
            .read(novel_id, target)?
            .into_iter()
            .filter(|stored| !stored.excluded)
            .map(|stored| stored.entry)
            .collect();
        entries.sort_by_key(|entry| entry.id);
        Ok(entries)
    }

    pub fn restore(&self, novel_id: i64, src: &str, now: &str) -> TranslationResult<bool> {
        self.edit(novel_id, |shelves| {
            let known = entries_of(shelves, src).next().is_some();
            mark(shelves, src, false, now);
            Ok(known)
        })
    }

    pub fn terms(&self, novel_id: i64) -> TranslationResult<Vec<DictTerm>> {
        let mut items: Vec<(TranslationTarget, StoredEntry)> = self
            .shelves(novel_id)?
            .into_iter()
            .flat_map(|(target, stored)| stored.into_iter().map(move |item| (target, item)))
            .collect();
        items.sort_by_key(|(_, item)| item.entry.id);
        let mut positions: HashMap<String, usize> = HashMap::new();
        let mut terms: Vec<DictTerm> = Vec::new();
        for (target, item) in items {
            let position = *positions.entry(item.entry.src.clone()).or_insert_with(|| {
                terms.push(empty_term(&item));
                terms.len() - 1
            });
            merge_into(&mut terms[position], target, item);
        }
        Ok(terms)
    }

    pub fn update(&self, novel_id: i64, entry: &DictEntry, now: &str) -> TranslationResult<bool> {
        let Some((_, old)) = self.find(novel_id, entry.id)? else {
            return Ok(false);
        };
        self.edit(novel_id, |shelves| {
            if entry.src != old.src && entries_of(shelves, &entry.src).next().is_some() {
                return Err(duplicate());
            }
            for item in entries_mut(shelves, &old.src) {
                item.entry.src = entry.src.clone();
                item.entry.kind = entry.kind.clone();
                item.entry.note = entry.note.clone();
                if item.entry.id == entry.id {
                    item.entry.dst = entry.dst.clone();
                }
                item.updated_at = now.to_string();
            }
            Ok(true)
        })
    }

    pub(crate) fn path(&self, novel_id: i64, target: TranslationTarget) -> PathBuf {
        TranslationFiles::new(self.root.clone())
            .translation_dir(novel_id, target)
            .join(DICTIONARY_FILE)
    }

    fn edit<T>(
        &self,
        novel_id: i64,
        change: impl FnOnce(&mut Vec<Shelf>) -> TranslationResult<T>,
    ) -> TranslationResult<T> {
        let before = self.shelves(novel_id)?;
        let mut after = before.clone();
        let result = change(&mut after)?;
        for ((target, stored), (_, old)) in after.iter().zip(&before) {
            if stored != old {
                self.write(novel_id, *target, stored)?;
            }
        }
        Ok(result)
    }

    fn read(
        &self,
        novel_id: i64,
        target: TranslationTarget,
    ) -> TranslationResult<Vec<StoredEntry>> {
        let path = self.path(novel_id, target);
        match read_if_exists(&path)? {
            Some(bytes) => decode_lines(&path, &bytes),
            None => Ok(Vec::new()),
        }
    }

    fn shelves(&self, novel_id: i64) -> TranslationResult<Vec<Shelf>> {
        TranslationTarget::ALL
            .into_iter()
            .map(|target| Ok((target, self.read(novel_id, target)?)))
            .collect()
    }

    fn write(
        &self,
        novel_id: i64,
        target: TranslationTarget,
        stored: &[StoredEntry],
    ) -> TranslationResult<()> {
        let path = self.path(novel_id, target);
        let mut bytes = Vec::new();
        for item in stored {
            bytes.extend(serde_json::to_vec(item).map_err(encode_error)?);
            bytes.push(b'\n');
        }
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir)?;
        }
        write_atomic(&path, &bytes)?;
        Ok(())
    }
}

pub fn entries_in(dict: &[DictEntry], texts: &[&str]) -> Vec<DictEntry> {
    let texts = lowercase_all(texts);
    dict.iter()
        .filter(|entry| !entry.dst.is_empty() && appears_in(&texts, &entry.src))
        .cloned()
        .collect()
}

pub fn appears_in(lowercase_texts: &[String], term: &str) -> bool {
    lowercase_texts.iter().any(|text| contains_term(text, term))
}

pub fn contains_term(lowercase_text: &str, term: &str) -> bool {
    let term = term.trim();
    !term.is_empty() && lowercase_text.contains(&term.to_lowercase())
}

pub fn lowercase_all(texts: &[&str]) -> Vec<String> {
    texts.iter().map(|text| text.to_lowercase()).collect()
}

fn decode_lines(path: &Path, bytes: &[u8]) -> TranslationResult<Vec<StoredEntry>> {
    bytes
        .split(|byte| *byte == b'\n')
        .filter(|line| !line.trim_ascii().is_empty())
        .map(|line| serde_json::from_slice(line).map_err(|error| invalid_file(path, error)))
        .collect()
}

fn duplicate() -> TranslationError {
    TranslationError::new(
        TranslationErrorCode::DictionaryDuplicate,
        "a dictionary entry with this source already exists",
    )
}

fn empty_term(item: &StoredEntry) -> DictTerm {
    DictTerm {
        src: item.entry.src.clone(),
        kind: item.entry.kind.clone(),
        note: String::new(),
        excluded: false,
        translations: BTreeMap::new(),
    }
}

fn entries_mut<'a>(
    shelves: &'a mut [Shelf],
    src: &'a str,
) -> impl Iterator<Item = &'a mut StoredEntry> {
    shelves
        .iter_mut()
        .flat_map(|(_, stored)| stored)
        .filter(move |item| item.entry.src == src)
}

fn entries_of<'a>(shelves: &'a [Shelf], src: &'a str) -> impl Iterator<Item = &'a StoredEntry> {
    shelves
        .iter()
        .flat_map(|(_, stored)| stored)
        .filter(move |item| item.entry.src == src)
}

fn is_excluded(shelves: &[Shelf], src: &str) -> bool {
    entries_of(shelves, src).any(|item| item.excluded)
}

fn mark(shelves: &mut [Shelf], src: &str, excluded: bool, now: &str) {
    for item in entries_mut(shelves, src).filter(|item| item.excluded != excluded) {
        item.excluded = excluded;
        item.updated_at = now.to_string();
    }
}

fn merge_into(term: &mut DictTerm, target: TranslationTarget, item: StoredEntry) {
    if term.note.is_empty() {
        term.note = item.entry.note;
    }
    term.excluded |= item.excluded;
    term.translations.insert(
        target.as_str(),
        TermTranslation {
            id: item.entry.id,
            dst: item.entry.dst,
        },
    );
}

fn next_id(shelves: &[Shelf]) -> i64 {
    let last = shelves
        .iter()
        .flat_map(|(_, stored)| stored)
        .map(|item| item.entry.id)
        .max();
    last.unwrap_or(0) + 1
}

fn put(
    shelves: &mut [Shelf],
    target: TranslationTarget,
    input: &DictInput,
    now: &str,
) -> DictEntry {
    let id = next_id(shelves);
    for item in entries_mut(shelves, &input.src) {
        item.entry.kind = input.kind.clone();
        item.entry.note = input.note.clone();
        item.updated_at = now.to_string();
    }
    let mut saved = DictEntry {
        id,
        src: input.src.clone(),
        dst: input.dst.clone(),
        kind: input.kind.clone(),
        note: input.note.clone(),
    };
    for (_, stored) in shelves.iter_mut().filter(|(owner, _)| *owner == target) {
        match stored.iter_mut().find(|item| item.entry.src == input.src) {
            Some(item) => {
                item.entry.dst = input.dst.clone();
                saved.id = item.entry.id;
            }
            None => stored.push(StoredEntry {
                entry: saved.clone(),
                excluded: false,
                created_at: now.to_string(),
                updated_at: now.to_string(),
            }),
        }
    }
    saved
}
