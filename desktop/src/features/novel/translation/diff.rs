use crate::features::novel::translation::models::DictChanges;
use crate::features::novel::translation::models::DictEntry;
use crate::features::novel::translation::models::DictInput;
use crate::features::novel::translation::service::DICT_TYPES;
use crate::features::preproduction::scripting::diff::DiffOp;
use crate::features::preproduction::scripting::diff::DiffSegment;
use crate::features::preproduction::scripting::diff::DiffStats;
use crate::features::preproduction::scripting::diff::FieldChange;
use crate::features::preproduction::scripting::diff::word_diff;
use serde::Deserialize;
use serde::Serialize;
use std::collections::HashSet;

const NOTE_FIELD: &str = "note";
const TYPE_FIELD: &str = "type";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DictionaryDiffRow {
    pub op: DiffOp,
    pub src: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub note: String,
    pub count: usize,
    pub segments: Vec<DiffSegment>,
    pub fields: Vec<FieldChange>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DictionaryDiff {
    pub stats: DiffStats,
    pub rows: Vec<DictionaryDiffRow>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DictionaryProposal {
    pub novel_id: i64,
    pub novel_title: String,
    pub target_id: String,
    pub lang: String,
    pub summary: String,
    pub diff: DictionaryDiff,
    pub incoming: DictChanges,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DictionaryIssue {
    pub src: String,
    pub error: String,
}

pub fn dictionary_diff(
    current: &[DictEntry],
    changes: &DictChanges,
    counts: &[usize],
) -> DictionaryDiff {
    let mut rows: Vec<DictionaryDiffRow> = changes
        .entries
        .iter()
        .zip(counts)
        .filter_map(|(input, count)| entry_row(find(current, &input.src), input, *count))
        .collect();
    rows.extend(
        changes
            .removed
            .iter()
            .filter_map(|src| find(current, src))
            .map(removed_row),
    );
    DictionaryDiff {
        stats: DiffStats {
            added: count_of(&rows, DiffOp::Added),
            removed: count_of(&rows, DiffOp::Removed),
            changed: count_of(&rows, DiffOp::Changed),
        },
        rows,
    }
}

pub fn dictionary_issues(
    current: &[DictEntry],
    excluded: &[String],
    changes: &DictChanges,
    counts: &[usize],
) -> Vec<DictionaryIssue> {
    let mut seen = HashSet::new();
    let mut issues = Vec::new();
    for (input, count) in changes.entries.iter().zip(counts) {
        let error = if input.src.is_empty() || input.dst.is_empty() {
            Some("src and dst must not be empty")
        } else if !DICT_TYPES.contains(&input.kind.as_str()) {
            Some("the type is unknown")
        } else if !seen.insert(input.src.as_str()) {
            Some("the term is listed more than once")
        } else if excluded.contains(&input.src) {
            Some("the user marked this string as not a term")
        } else if *count == 0 && find(current, &input.src).is_none() {
            Some("the term does not appear in the source text")
        } else {
            None
        };
        issues.extend(error.map(|error| issue(&input.src, error)));
    }
    for src in &changes.removed {
        if !seen.insert(src.as_str()) {
            issues.push(issue(src, "the term is listed more than once"));
        } else if find(current, src).is_none() {
            issues.push(issue(src, "the term is not in the dictionary"));
        }
    }
    issues
}

fn change(field: &str, from: &str, to: &str) -> Option<FieldChange> {
    (from != to).then(|| FieldChange {
        field: field.to_string(),
        from: from.to_string(),
        to: to.to_string(),
    })
}

fn count_of(rows: &[DictionaryDiffRow], op: DiffOp) -> i64 {
    rows.iter().filter(|row| row.op == op).count() as i64
}

fn entry_row(
    current: Option<&DictEntry>,
    input: &DictInput,
    count: usize,
) -> Option<DictionaryDiffRow> {
    let (op, before, fields) = match current {
        None => (DiffOp::Added, "", Vec::new()),
        Some(entry) => {
            let fields: Vec<FieldChange> = [
                change(TYPE_FIELD, &entry.kind, &input.kind),
                change(NOTE_FIELD, &entry.note, &input.note),
            ]
            .into_iter()
            .flatten()
            .collect();
            if fields.is_empty() && entry.dst == input.dst {
                return None;
            }
            (DiffOp::Changed, entry.dst.as_str(), fields)
        }
    };
    Some(DictionaryDiffRow {
        op,
        src: input.src.clone(),
        kind: input.kind.clone(),
        note: input.note.clone(),
        count,
        segments: word_diff(before, &input.dst),
        fields,
    })
}

fn find<'a>(current: &'a [DictEntry], src: &str) -> Option<&'a DictEntry> {
    current.iter().find(|entry| entry.src == src)
}

fn issue(src: &str, error: &str) -> DictionaryIssue {
    DictionaryIssue {
        src: src.to_string(),
        error: error.to_string(),
    }
}

fn removed_row(entry: &DictEntry) -> DictionaryDiffRow {
    DictionaryDiffRow {
        op: DiffOp::Removed,
        src: entry.src.clone(),
        kind: entry.kind.clone(),
        note: entry.note.clone(),
        count: 0,
        segments: word_diff(&entry.dst, ""),
        fields: Vec::new(),
    }
}
