use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::preproduction::lookbook::models::LookbookVariant;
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

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LookbookIncoming {
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub variants: Vec<LookbookVariantText>,
}

impl LookbookIncoming {
    pub fn trimmed(self) -> Self {
        Self {
            description: self.description.map(|text| text.trim().to_string()),
            variants: self
                .variants
                .into_iter()
                .map(|variant| LookbookVariantText {
                    id: variant.id,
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

    fn description(error: &str) -> Self {
        Self {
            field: Some(DESCRIPTION_FIELD.to_string()),
            variant_id: None,
            error: error.to_string(),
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

pub fn lookbook_diff(entry: &LookbookEntry, incoming: &LookbookIncoming) -> LookbookDiff {
    let mut rows = vec![text_row(
        LookbookTarget::Entry,
        &entry.id,
        &entry.name,
        &entry.description,
        incoming.description.as_deref(),
    )];
    rows.extend(
        entry
            .variants
            .iter()
            .filter(|variant| !variant.base)
            .map(|variant| variant_row(variant, incoming)),
    );
    LookbookDiff {
        stats: diff_stats(&rows),
        rows,
    }
}

pub fn incoming_issues(entry: &LookbookEntry, incoming: &LookbookIncoming) -> Vec<LookbookIssue> {
    let mut issues = Vec::new();
    if incoming
        .description
        .as_deref()
        .is_some_and(|text| text.trim().is_empty())
    {
        issues.push(LookbookIssue::description("must not be empty"));
    }
    let mut seen = HashSet::new();
    for text in &incoming.variants {
        if let Some(error) = variant_issue(entry, text, &mut seen) {
            issues.push(LookbookIssue::variant(&text.id, error));
        }
    }
    issues
}

pub fn apply_incoming(
    entry: &mut LookbookEntry,
    incoming: &LookbookIncoming,
) -> Result<(), String> {
    let issues = incoming_issues(entry, incoming);
    if !issues.is_empty() {
        let errors: Vec<String> = issues.iter().map(issue_text).collect();
        return Err(errors.join("; "));
    }
    if let Some(description) = &incoming.description {
        entry.description = description.trim().to_string();
    }
    for text in &incoming.variants {
        if let Some(variant) = entry.variants.iter_mut().find(|item| item.id == text.id) {
            variant.description = text.description.trim().to_string();
        }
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
    let changed = rows.iter().filter(|row| row.op == DiffOp::Changed).count();
    DiffStats {
        changed: changed as i64,
        ..DiffStats::default()
    }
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
    format!("~ [{label}] {text}")
}
