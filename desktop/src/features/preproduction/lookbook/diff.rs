use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use crate::features::preproduction::lookbook::rules::MAX_VARIANTS;
use crate::features::preproduction::lookbook::rules::blank_base;
use crate::features::preproduction::lookbook::rules::name_key;
use crate::features::preproduction::lookbook::rules::next_variant_id;
use crate::features::preproduction::lookbook::rules::seeded_entry_id;
use crate::features::preproduction::scripting::diff::DiffOp;
use crate::features::preproduction::scripting::diff::DiffSegment;
use crate::features::preproduction::scripting::diff::DiffStats;
use crate::features::preproduction::scripting::diff::SegmentKind;
use crate::features::preproduction::scripting::diff::push_unchanged;
use crate::features::preproduction::scripting::diff::word_diff;
use crate::shared::text::truncate;
use serde::Deserialize;
use serde::Serialize;
use std::collections::HashSet;

const PREVIEW_CHARS: usize = 60;
const DESCRIPTION_FIELD: &str = "description";
const NAME_FIELD: &str = "name";
const KB_FIELD: &str = "kbId";
const NEW_VARIANT_PREFIX: &str = "new-";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LookbookTarget {
    Entry,
    Variant,
}

impl LookbookTarget {
    fn as_str(self) -> &'static str {
        match self {
            LookbookTarget::Entry => "entry",
            LookbookTarget::Variant => "variant",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LookbookDiffRow {
    pub target: LookbookTarget,
    pub id: String,
    pub name: String,
    pub op: DiffOp,
    pub segments: Vec<DiffSegment>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LookbookDiff {
    pub stats: DiffStats,
    pub rows: Vec<LookbookDiffRow>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LookbookVariantText {
    pub id: String,
    pub description: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LookbookNewEntry {
    pub kind: LookbookKind,
    pub name: String,
    #[serde(default)]
    pub kb_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LookbookNewVariant {
    pub name: String,
    pub description: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LookbookIncoming {
    #[serde(default)]
    pub entry: Option<LookbookNewEntry>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub variants: Vec<LookbookVariantText>,
    #[serde(default)]
    pub added: Vec<LookbookNewVariant>,
}

impl LookbookIncoming {
    pub fn trimmed(self) -> Self {
        Self {
            entry: self.entry.map(trimmed_entry),
            description: self.description.map(|text| text.trim().to_string()),
            variants: self
                .variants
                .into_iter()
                .map(|variant| LookbookVariantText {
                    id: variant.id,
                    description: variant.description.trim().to_string(),
                })
                .collect(),
            added: self
                .added
                .into_iter()
                .map(|variant| LookbookNewVariant {
                    name: variant.name.trim().to_string(),
                    description: variant.description.trim().to_string(),
                })
                .collect(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LookbookProposal {
    pub project_id: i64,
    pub entry_id: String,
    pub entry_kind: LookbookKind,
    pub entry_name: String,
    pub summary: String,
    pub diff: LookbookDiff,
    pub incoming: LookbookIncoming,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LookbookIssue {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub field: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub variant_id: Option<String>,
    pub error: String,
}

impl LookbookIssue {
    pub fn general(error: impl Into<String>) -> Self {
        Self {
            field: None,
            variant_id: None,
            error: error.into(),
        }
    }

    pub fn field(field: impl Into<String>, error: impl Into<String>) -> Self {
        Self {
            field: Some(field.into()),
            variant_id: None,
            error: error.into(),
        }
    }

    fn variant(id: &str, error: String) -> Self {
        Self {
            field: None,
            variant_id: Some(id.to_string()),
            error,
        }
    }
}

pub fn proposed_entry_id(book: &LookbookBook, entry: &LookbookNewEntry) -> String {
    seeded_entry_id(book, &format!("{:?}:{}", entry.kind, name_key(&entry.name)))
}

pub fn target_entry(
    book: &LookbookBook,
    entry_id: &str,
    incoming: &LookbookIncoming,
) -> Result<LookbookEntry, String> {
    let current = book.entries.iter().find(|entry| entry.id == entry_id);
    match (&incoming.entry, current) {
        (Some(_), Some(_)) => Err(format!("lookbook entry {entry_id} already exists")),
        (Some(new), None) => Ok(draft_entry(entry_id, new)),
        (None, Some(entry)) => Ok(entry.clone()),
        (None, None) => Err(format!("lookbook entry {entry_id} not found")),
    }
}

pub fn lookbook_diff(entry: &LookbookEntry, incoming: &LookbookIncoming) -> LookbookDiff {
    let mut rows = vec![entry_row(entry, incoming)];
    rows.extend(
        entry
            .variants
            .iter()
            .filter(|variant| !variant.base)
            .map(|variant| variant_row(variant, incoming)),
    );
    rows.extend(incoming.added.iter().enumerate().map(added_variant_row));
    LookbookDiff {
        stats: diff_stats(&rows),
        rows,
    }
}

pub fn incoming_issues(
    book: &LookbookBook,
    entry: &LookbookEntry,
    incoming: &LookbookIncoming,
) -> Vec<LookbookIssue> {
    let mut issues = Vec::new();
    if incoming
        .description
        .as_deref()
        .is_some_and(|text| text.trim().is_empty())
    {
        issues.push(LookbookIssue::field(DESCRIPTION_FIELD, "must not be empty"));
    }
    if let Some(new) = &incoming.entry {
        issues.extend(new_entry_issues(book, new, incoming));
    }
    let mut seen = HashSet::new();
    for text in &incoming.variants {
        if let Some(error) = variant_issue(entry, text, &mut seen) {
            issues.push(LookbookIssue::variant(&text.id, error));
        }
    }
    issues.extend(added_issues(entry, &incoming.added));
    issues
}

pub fn apply_to_book(
    book: &mut LookbookBook,
    entry_id: &str,
    incoming: &LookbookIncoming,
) -> Result<(), String> {
    let mut entry = target_entry(book, entry_id, incoming)?;
    let issues = incoming_issues(book, &entry, incoming);
    if !issues.is_empty() {
        let errors: Vec<String> = issues.iter().map(issue_text).collect();
        return Err(errors.join("; "));
    }
    apply_texts(&mut entry, incoming);
    for added in &incoming.added {
        let variant = new_variant(next_variant_id(book), added);
        entry.variants.push(variant);
    }
    match book.entries.iter_mut().find(|item| item.id == entry.id) {
        Some(current) => *current = entry,
        None => book.entries.push(entry),
    }
    Ok(())
}

pub fn preview(diff: &LookbookDiff) -> Vec<String> {
    let mut lines = Vec::new();
    let mut unchanged = 0;
    for row in &diff.rows {
        if row.op == DiffOp::Same {
            unchanged += 1;
            continue;
        }
        push_unchanged(&mut lines, unchanged);
        unchanged = 0;
        lines.push(row_line(row));
    }
    push_unchanged(&mut lines, unchanged);
    lines
}

fn trimmed_entry(entry: LookbookNewEntry) -> LookbookNewEntry {
    LookbookNewEntry {
        kind: entry.kind,
        name: entry.name.trim().to_string(),
        kb_id: entry
            .kb_id
            .map(|id| id.trim().to_string())
            .filter(|id| !id.is_empty()),
    }
}

fn draft_entry(entry_id: &str, new: &LookbookNewEntry) -> LookbookEntry {
    LookbookEntry {
        id: entry_id.to_string(),
        kind: new.kind,
        kb_id: new.kb_id.clone(),
        name: new.name.clone(),
        variants: vec![blank_base()],
        ..LookbookEntry::default()
    }
}

fn new_variant(id: String, added: &LookbookNewVariant) -> LookbookVariant {
    LookbookVariant {
        id,
        name: added.name.trim().to_string(),
        description: added.description.trim().to_string(),
        ..LookbookVariant::default()
    }
}

fn apply_texts(entry: &mut LookbookEntry, incoming: &LookbookIncoming) {
    if let Some(description) = &incoming.description {
        entry.description = description.trim().to_string();
    }
    for text in &incoming.variants {
        if let Some(variant) = entry.variants.iter_mut().find(|item| item.id == text.id) {
            variant.description = text.description.trim().to_string();
        }
    }
}

fn new_entry_issues(
    book: &LookbookBook,
    new: &LookbookNewEntry,
    incoming: &LookbookIncoming,
) -> Vec<LookbookIssue> {
    let mut issues = Vec::new();
    let key = name_key(&new.name);
    if key.is_empty() {
        issues.push(LookbookIssue::field(NAME_FIELD, "must not be empty"));
    }
    if incoming.description.is_none() {
        issues.push(LookbookIssue::field(
            DESCRIPTION_FIELD,
            "a new entry needs a description",
        ));
    }
    if let Some(twin) = named_twin(book, new.kind, &key) {
        issues.push(LookbookIssue::field(
            NAME_FIELD,
            format!(
                "entry {} already has this name; change it with its entryId",
                twin.id
            ),
        ));
    }
    if let Some(twin) = new
        .kb_id
        .as_deref()
        .and_then(|kb_id| linked_twin(book, kb_id))
    {
        issues.push(LookbookIssue::field(
            KB_FIELD,
            format!(
                "entry {} is already linked to this knowledge entity",
                twin.id
            ),
        ));
    }
    if !incoming.variants.is_empty() {
        issues.push(LookbookIssue::general(
            "a new entry has no variants to change yet; send its variants in `newVariants`",
        ));
    }
    issues
}

fn named_twin<'a>(
    book: &'a LookbookBook,
    kind: LookbookKind,
    key: &str,
) -> Option<&'a LookbookEntry> {
    if key.is_empty() {
        return None;
    }
    book.entries
        .iter()
        .find(|entry| entry.kind == kind && name_key(&entry.name) == key)
}

fn linked_twin<'a>(book: &'a LookbookBook, kb_id: &str) -> Option<&'a LookbookEntry> {
    book.entries
        .iter()
        .find(|entry| entry.kb_id.as_deref() == Some(kb_id))
}

fn added_issues(entry: &LookbookEntry, added: &[LookbookNewVariant]) -> Vec<LookbookIssue> {
    let mut issues = Vec::new();
    let mut names: HashSet<String> = entry
        .variants
        .iter()
        .map(|variant| name_key(&variant.name))
        .collect();
    for (index, variant) in added.iter().enumerate() {
        if let Some(error) = added_issue(variant, &mut names) {
            issues.push(LookbookIssue::field(added_field(index), error));
        }
    }
    let total = entry.variants.len() + added.len();
    if total > MAX_VARIANTS {
        issues.push(LookbookIssue::general(format!(
            "an entry holds at most {MAX_VARIANTS} variants; it would have {total}"
        )));
    }
    issues
}

fn added_issue(variant: &LookbookNewVariant, names: &mut HashSet<String>) -> Option<String> {
    let key = name_key(&variant.name);
    if key.is_empty() {
        return Some("the name must not be empty".to_string());
    }
    if !names.insert(key) {
        return Some("the entry already has a variant with this name".to_string());
    }
    if variant.description.trim().is_empty() {
        return Some("the description must not be empty".to_string());
    }
    None
}

fn added_field(index: usize) -> String {
    format!("newVariants[{index}]")
}

fn variant_issue(
    entry: &LookbookEntry,
    text: &LookbookVariantText,
    seen: &mut HashSet<String>,
) -> Option<String> {
    if !seen.insert(text.id.clone()) {
        return Some("the variant is listed twice".to_string());
    }
    let Some(variant) = entry.variants.iter().find(|item| item.id == text.id) else {
        return Some(format!("not a variant of entry {}", entry.id));
    };
    if variant.base {
        return Some(
            "the base variant uses the entry description; change `description` instead".to_string(),
        );
    }
    if text.description.trim().is_empty() {
        return Some("the description must not be empty".to_string());
    }
    None
}

fn issue_text(issue: &LookbookIssue) -> String {
    match (&issue.field, &issue.variant_id) {
        (_, Some(id)) => format!("variant {id}: {}", issue.error),
        (Some(field), None) => format!("{field}: {}", issue.error),
        (None, None) => issue.error.clone(),
    }
}

fn entry_row(entry: &LookbookEntry, incoming: &LookbookIncoming) -> LookbookDiffRow {
    let proposed = incoming.description.as_deref();
    if incoming.entry.is_some() {
        return added_row(
            LookbookTarget::Entry,
            &entry.id,
            &entry.name,
            proposed.unwrap_or_default(),
        );
    }
    text_row(
        LookbookTarget::Entry,
        &entry.id,
        &entry.name,
        &entry.description,
        proposed,
    )
}

fn added_variant_row((index, variant): (usize, &LookbookNewVariant)) -> LookbookDiffRow {
    added_row(
        LookbookTarget::Variant,
        &format!("{NEW_VARIANT_PREFIX}{}", index + 1),
        &variant.name,
        &variant.description,
    )
}

fn added_row(target: LookbookTarget, id: &str, name: &str, text: &str) -> LookbookDiffRow {
    let after = text.trim();
    let segments = if after.is_empty() {
        Vec::new()
    } else {
        vec![DiffSegment {
            kind: SegmentKind::Added,
            text: after.to_string(),
        }]
    };
    LookbookDiffRow {
        target,
        id: id.to_string(),
        name: name.to_string(),
        op: DiffOp::Added,
        segments,
    }
}

fn variant_row(variant: &LookbookVariant, incoming: &LookbookIncoming) -> LookbookDiffRow {
    let proposed = incoming
        .variants
        .iter()
        .find(|item| item.id == variant.id)
        .map(|item| item.description.as_str());
    text_row(
        LookbookTarget::Variant,
        &variant.id,
        &variant.name,
        &variant.description,
        proposed,
    )
}

fn text_row(
    target: LookbookTarget,
    id: &str,
    name: &str,
    current: &str,
    proposed: Option<&str>,
) -> LookbookDiffRow {
    let before = current.trim();
    let changed = proposed
        .map(str::trim)
        .filter(|after| !after.is_empty() && *after != before);
    let (op, segments) = match changed {
        Some(after) => (DiffOp::Changed, word_diff(before, after)),
        None => (DiffOp::Same, same_segments(before)),
    };
    LookbookDiffRow {
        target,
        id: id.to_string(),
        name: name.to_string(),
        op,
        segments,
    }
}

fn same_segments(text: &str) -> Vec<DiffSegment> {
    if text.is_empty() {
        return Vec::new();
    }
    vec![DiffSegment {
        kind: SegmentKind::Same,
        text: text.to_string(),
    }]
}

fn diff_stats(rows: &[LookbookDiffRow]) -> DiffStats {
    DiffStats {
        added: count_op(rows, DiffOp::Added),
        changed: count_op(rows, DiffOp::Changed),
        ..DiffStats::default()
    }
}

fn count_op(rows: &[LookbookDiffRow], op: DiffOp) -> i64 {
    rows.iter().filter(|row| row.op == op).count() as i64
}

fn new_text(row: &LookbookDiffRow) -> String {
    row.segments
        .iter()
        .filter(|segment| segment.kind != SegmentKind::Removed)
        .map(|segment| segment.text.as_str())
        .collect()
}

fn row_line(row: &LookbookDiffRow) -> String {
    let text = truncate(&new_text(row), PREVIEW_CHARS);
    let mut label = format!("{} {}", row.target.as_str(), row.id);
    if !row.name.is_empty() {
        label.push_str(&format!(" {}", row.name));
    }
    let mark = if row.op == DiffOp::Added { '+' } else { '~' };
    format!("{mark} [{label}] {text}")
}
