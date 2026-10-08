use crate::features::library::models::LibraryError;
use crate::features::library::models::LibraryErrorCode;
use crate::features::library::models::LibraryPronunciation;
use crate::features::library::models::LibraryResult;
use crate::features::library::models::PronunciationInput;
use crate::features::library::models::PronunciationPatch;
use crate::features::library::models::PronunciationScope;
use rusqlite::Connection;
use rusqlite::OptionalExtension;
use rusqlite::params;
use std::collections::HashMap;
use unicode_normalization::UnicodeNormalization;

pub const TERM_MAX: usize = 120;
pub const PRONUNCIATION_MAX: usize = 240;
pub const NOTE_MAX: usize = 500;

const COLUMNS: &str =
    "id, term, pronunciation, case_sensitive, enabled, scope, created_at, updated_at, note";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PronunciationRule {
    pub id: i64,
    pub term: String,
    pub replacement: String,
    pub case_sensitive: bool,
    pub voice_specific: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Swap {
    pub spoken: String,
    pub original: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Spoken {
    pub text: String,
    pub swaps: Vec<Swap>,
}

struct Candidate {
    start: usize,
    end: usize,
    length: usize,
    rule: usize,
}

pub fn normalize_term(term: &str) -> LibraryResult<String> {
    let term: String = term.trim().nfc().collect();
    if term.is_empty() {
        return Err(invalid("term must not be empty"));
    }
    if term.chars().count() > TERM_MAX {
        return Err(invalid(format!("term exceeds {TERM_MAX} characters")));
    }
    Ok(term)
}

pub fn normalize_pronunciation(value: &str) -> LibraryResult<String> {
    let value: String = value.trim().nfc().collect();
    if value.is_empty() {
        return Err(invalid("pronunciation must not be empty"));
    }
    if value.chars().count() > PRONUNCIATION_MAX {
        return Err(invalid(format!(
            "pronunciation exceeds {PRONUNCIATION_MAX} characters"
        )));
    }
    Ok(value)
}

pub fn normalize_note(value: &str) -> LibraryResult<String> {
    let value: String = value.trim().nfc().collect();
    if value.chars().count() > NOTE_MAX {
        return Err(invalid(format!("note exceeds {NOTE_MAX} characters")));
    }
    Ok(value)
}

pub fn normalize_patch(patch: &PronunciationPatch) -> LibraryResult<PronunciationPatch> {
    Ok(PronunciationPatch {
        term: patch.term.as_deref().map(normalize_term).transpose()?,
        pronunciation: patch
            .pronunciation
            .as_deref()
            .map(normalize_pronunciation)
            .transpose()?,
        note: patch.note.as_deref().map(normalize_note).transpose()?,
        ..patch.clone()
    })
}

pub fn list(conn: &Connection) -> LibraryResult<Vec<LibraryPronunciation>> {
    let sql = format!(
        "SELECT {COLUMNS} FROM ws_library_pronunciations ORDER BY created_at DESC, id DESC"
    );
    let mut statement = conn.prepare(&sql)?;
    let rows = statement.query_map([], from_row)?;
    let mut entries = rows.collect::<rusqlite::Result<Vec<_>>>()?;
    let mut voices = voice_ids_by_entry(conn)?;
    for entry in &mut entries {
        entry.voice_ids = voices.remove(&entry.id).unwrap_or_default();
    }
    Ok(entries)
}

pub fn get(conn: &Connection, id: i64) -> LibraryResult<LibraryPronunciation> {
    let sql = format!("SELECT {COLUMNS} FROM ws_library_pronunciations WHERE id = ?1");
    let mut entry = conn
        .query_row(&sql, [id], from_row)
        .optional()?
        .ok_or_else(|| not_found(id))?;
    entry.voice_ids = voice_ids_of(conn, id)?;
    Ok(entry)
}

pub fn insert(conn: &Connection, input: &PronunciationInput, now: &str) -> LibraryResult<i64> {
    conn.execute(
        "INSERT INTO ws_library_pronunciations (term, pronunciation, case_sensitive, enabled, scope, created_at, updated_at, note) VALUES (?1, ?2, ?3, 1, ?4, ?5, ?5, ?6)",
        params![
            normalize_term(&input.term)?,
            normalize_pronunciation(&input.pronunciation)?,
            input.case_sensitive,
            PronunciationScope::Global.as_str(),
            now,
            normalize_note(&input.note)?,
        ],
    )?;
    Ok(conn.last_insert_rowid())
}

pub fn update(
    conn: &Connection,
    id: i64,
    patch: &PronunciationPatch,
    now: &str,
) -> LibraryResult<LibraryPronunciation> {
    get(conn, id)?;
    if let Some(term) = patch.term.as_deref() {
        set_column(conn, id, "term", term)?;
    }
    if let Some(pronunciation) = patch.pronunciation.as_deref() {
        set_column(conn, id, "pronunciation", pronunciation)?;
    }
    if let Some(note) = patch.note.as_deref() {
        set_column(conn, id, "note", note)?;
    }
    if let Some(case_sensitive) = patch.case_sensitive {
        set_column(conn, id, "case_sensitive", case_sensitive)?;
    }
    if let Some(enabled) = patch.enabled {
        set_column(conn, id, "enabled", enabled)?;
    }
    if let Some(scope) = patch.scope {
        set_column(conn, id, "scope", scope.as_str())?;
    }
    if let Some(voice_ids) = patch.voice_ids.as_deref() {
        replace_voices(conn, id, voice_ids)?;
    }
    conn.execute(
        "UPDATE ws_library_pronunciations SET updated_at = ?1 WHERE id = ?2",
        params![now, id],
    )?;
    get(conn, id)
}

pub fn delete(conn: &Connection, id: i64) -> LibraryResult<usize> {
    Ok(conn.execute("DELETE FROM ws_library_pronunciations WHERE id = ?1", [id])?)
}

pub fn rules_for_voice(conn: &Connection, voice_id: i64) -> LibraryResult<Vec<PronunciationRule>> {
    let mut statement = conn.prepare(
        "SELECT p.id, p.term, p.pronunciation, p.case_sensitive, p.scope = 'voices' FROM ws_library_pronunciations p WHERE p.enabled = 1 AND (p.scope = 'global' OR EXISTS (SELECT 1 FROM ws_library_pronunciation_voices v WHERE v.pronunciation_id = p.id AND v.voice_id = ?1)) ORDER BY p.id",
    )?;
    let rows = statement.query_map([voice_id], |row| {
        Ok(PronunciationRule {
            id: row.get(0)?,
            term: row.get(1)?,
            replacement: row.get(2)?,
            case_sensitive: row.get(3)?,
            voice_specific: row.get(4)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub fn apply(text: &str, rules: &[PronunciationRule]) -> Spoken {
    if rules.is_empty() {
        return Spoken {
            text: text.to_string(),
            swaps: Vec::new(),
        };
    }
    let source: String = text.nfc().collect();
    let chars: Vec<(usize, char)> = source.char_indices().collect();
    let mut candidates = Vec::new();
    for (index, rule) in rules.iter().enumerate() {
        collect_matches(&source, &chars, rule, index, &mut candidates);
    }
    candidates.sort_by(|left, right| ordering(left, right, rules));
    substitute(&source, &candidates, rules)
}

fn ordering(
    left: &Candidate,
    right: &Candidate,
    rules: &[PronunciationRule],
) -> std::cmp::Ordering {
    left.start
        .cmp(&right.start)
        .then(
            rules[right.rule]
                .voice_specific
                .cmp(&rules[left.rule].voice_specific),
        )
        .then(right.length.cmp(&left.length))
        .then(left.rule.cmp(&right.rule))
}

fn substitute(source: &str, candidates: &[Candidate], rules: &[PronunciationRule]) -> Spoken {
    let mut text = String::with_capacity(source.len());
    let mut swaps = Vec::new();
    let mut cursor = 0;
    for candidate in candidates {
        if candidate.start < cursor {
            continue;
        }
        let rule = &rules[candidate.rule];
        text.push_str(&source[cursor..candidate.start]);
        text.push_str(&rule.replacement);
        swaps.push(Swap {
            spoken: rule.replacement.clone(),
            original: source[candidate.start..candidate.end].to_string(),
        });
        cursor = candidate.end;
    }
    text.push_str(&source[cursor..]);
    Spoken { text, swaps }
}

fn collect_matches(
    source: &str,
    chars: &[(usize, char)],
    rule: &PronunciationRule,
    index: usize,
    found: &mut Vec<Candidate>,
) {
    let term: Vec<char> = rule.term.chars().collect();
    if term.is_empty() || term.len() > chars.len() {
        return;
    }
    let needs_start = term.first().is_some_and(|c| c.is_alphanumeric());
    let needs_end = term.last().is_some_and(|c| c.is_alphanumeric());
    for start in 0..=(chars.len() - term.len()) {
        let end = start + term.len();
        if !matches_at(chars, start, &term, rule.case_sensitive) {
            continue;
        }
        if needs_start && start > 0 && chars[start - 1].1.is_alphanumeric() {
            continue;
        }
        if needs_end && end < chars.len() && chars[end].1.is_alphanumeric() {
            continue;
        }
        let end_byte = chars.get(end).map_or(source.len(), |(byte, _)| *byte);
        found.push(Candidate {
            start: chars[start].0,
            end: end_byte,
            length: term.len(),
            rule: index,
        });
    }
}

fn matches_at(chars: &[(usize, char)], start: usize, term: &[char], case_sensitive: bool) -> bool {
    term.iter()
        .enumerate()
        .all(|(offset, expected)| same_char(chars[start + offset].1, *expected, case_sensitive))
}

fn same_char(actual: char, expected: char, case_sensitive: bool) -> bool {
    actual == expected || (!case_sensitive && actual.to_lowercase().eq(expected.to_lowercase()))
}

fn set_column(
    conn: &Connection,
    id: i64,
    column: &str,
    value: impl rusqlite::ToSql,
) -> LibraryResult<()> {
    conn.execute(
        &format!("UPDATE ws_library_pronunciations SET {column} = ?1 WHERE id = ?2"),
        params![value, id],
    )?;
    Ok(())
}

fn replace_voices(conn: &Connection, id: i64, voice_ids: &[i64]) -> LibraryResult<()> {
    conn.execute(
        "DELETE FROM ws_library_pronunciation_voices WHERE pronunciation_id = ?1",
        [id],
    )?;
    for voice_id in voice_ids {
        conn.execute(
            "INSERT OR IGNORE INTO ws_library_pronunciation_voices (pronunciation_id, voice_id) SELECT ?1, id FROM ws_library_voices WHERE id = ?2",
            params![id, voice_id],
        )?;
    }
    Ok(())
}

fn voice_ids_of(conn: &Connection, id: i64) -> LibraryResult<Vec<i64>> {
    let mut statement = conn.prepare(
        "SELECT voice_id FROM ws_library_pronunciation_voices WHERE pronunciation_id = ?1 ORDER BY voice_id",
    )?;
    let rows = statement.query_map([id], |row| row.get(0))?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

fn voice_ids_by_entry(conn: &Connection) -> LibraryResult<HashMap<i64, Vec<i64>>> {
    let mut statement = conn.prepare(
        "SELECT pronunciation_id, voice_id FROM ws_library_pronunciation_voices ORDER BY voice_id",
    )?;
    let rows = statement.query_map([], |row| Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?)))?;
    let mut grouped: HashMap<i64, Vec<i64>> = HashMap::new();
    for row in rows {
        let (entry, voice) = row?;
        grouped.entry(entry).or_default().push(voice);
    }
    Ok(grouped)
}

fn from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<LibraryPronunciation> {
    let scope = row.get::<_, String>(5)?;
    let scope = PronunciationScope::parse(&scope).ok_or_else(|| {
        rusqlite::Error::FromSqlConversionFailure(
            5,
            rusqlite::types::Type::Text,
            format!("invalid pronunciation scope: {scope}").into(),
        )
    })?;
    Ok(LibraryPronunciation {
        id: row.get(0)?,
        term: row.get(1)?,
        pronunciation: row.get(2)?,
        case_sensitive: row.get(3)?,
        enabled: row.get(4)?,
        scope,
        voice_ids: Vec::new(),
        created_at: row.get(6)?,
        updated_at: row.get(7)?,
        note: row.get(8)?,
    })
}

fn invalid(detail: impl Into<String>) -> LibraryError {
    LibraryError::new(LibraryErrorCode::PronunciationInvalid, detail)
}

fn not_found(id: i64) -> LibraryError {
    LibraryError::new(
        LibraryErrorCode::PronunciationNotFound,
        format!("pronunciation {id} does not exist"),
    )
}
