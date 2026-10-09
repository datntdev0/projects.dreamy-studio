use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::shared::text::truncate;
use serde::Deserialize;
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DiffOp {
    Same,
    Added,
    Removed,
    Changed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SegmentKind {
    Same,
    Added,
    Removed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffSegment {
    pub kind: SegmentKind,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FieldChange {
    pub field: String,
    pub from: String,
    pub to: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffRow {
    pub op: DiffOp,
    pub block: ScriptBlock,
    pub segments: Vec<DiffSegment>,
    pub fields: Vec<FieldChange>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffStats {
    pub added: i64,
    pub removed: i64,
    pub changed: i64,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptingDiff {
    pub stats: DiffStats,
    pub rows: Vec<DiffRow>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptingProposal {
    pub project_id: i64,
    pub unit_id: String,
    pub unit: String,
    pub unit_no: i64,
    pub unit_title: String,
    pub summary: String,
    pub cast: Vec<CastMember>,
    pub diff: ScriptingDiff,
    #[serde(default)]
    pub incoming: Vec<ScriptBlock>,
}

const MAX_WORD_CELLS: usize = 40_000;
const SCENE_JOINER: &str = " — ";
const PREVIEW_CHARS: usize = 60;

struct AlignStep {
    kind: SegmentKind,
    left: Option<usize>,
    right: Option<usize>,
}

pub fn scripting_diff(current: &[ScriptBlock], incoming: &[ScriptBlock]) -> ScriptingDiff {
    let rows: Vec<DiffRow> = align(current, incoming, same_block_id)
        .into_iter()
        .map(|step| step_row(&step, current, incoming))
        .collect();
    ScriptingDiff {
        stats: diff_stats(&rows),
        rows,
    }
}

pub fn block_text(block: &ScriptBlock) -> String {
    match block.kind.as_str() {
        "pause" => seconds_text(block.ms),
        "scene" => joined(&[&block.loc, &block.time]),
        "shot" => joined(&[&block.shot, &block.text]),
        _ => block.text.clone(),
    }
}

pub fn preview(diff: &ScriptingDiff) -> Vec<String> {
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

fn lcs_table<T>(left: &[T], right: &[T], same: fn(&T, &T) -> bool) -> Vec<Vec<u32>> {
    let mut table = vec![vec![0u32; right.len() + 1]; left.len() + 1];
    for i in (0..left.len()).rev() {
        for j in (0..right.len()).rev() {
            table[i][j] = if same(&left[i], &right[j]) {
                table[i + 1][j + 1] + 1
            } else {
                table[i + 1][j].max(table[i][j + 1])
            };
        }
    }
    table
}

fn align<T>(left: &[T], right: &[T], same: fn(&T, &T) -> bool) -> Vec<AlignStep> {
    let table = lcs_table(left, right, same);
    let mut steps = Vec::with_capacity(left.len().max(right.len()));
    let (mut i, mut j) = (0, 0);
    while i < left.len() || j < right.len() {
        if i < left.len() && j < right.len() && same(&left[i], &right[j]) {
            steps.push(step(SegmentKind::Same, Some(i), Some(j)));
            i += 1;
            j += 1;
        } else if j >= right.len() || (i < left.len() && table[i + 1][j] >= table[i][j + 1]) {
            steps.push(step(SegmentKind::Removed, Some(i), None));
            i += 1;
        } else {
            steps.push(step(SegmentKind::Added, None, Some(j)));
            j += 1;
        }
    }
    steps
}

fn step(kind: SegmentKind, left: Option<usize>, right: Option<usize>) -> AlignStep {
    AlignStep { kind, left, right }
}

fn same_block_id(left: &ScriptBlock, right: &ScriptBlock) -> bool {
    left.id == right.id
}

fn same_token(left: &&str, right: &&str) -> bool {
    left == right
}

fn seconds_text(ms: i64) -> String {
    let tenths = (ms + 50).div_euclid(100);
    format!("{}.{}s", tenths.div_euclid(10), tenths.rem_euclid(10))
}

fn joined(parts: &[&String]) -> String {
    parts
        .iter()
        .filter(|part| !part.is_empty())
        .map(|part| part.as_str())
        .collect::<Vec<_>>()
        .join(SCENE_JOINER)
}

fn tokens(text: &str) -> Vec<&str> {
    let mut tokens = Vec::new();
    let mut start = 0;
    let mut space = None;
    for (index, ch) in text.char_indices() {
        let is_space = ch.is_whitespace();
        if space.is_some_and(|previous| previous != is_space) {
            tokens.push(&text[start..index]);
            start = index;
        }
        space = Some(is_space);
    }
    if start < text.len() {
        tokens.push(&text[start..]);
    }
    tokens
}

fn push_segment(segments: &mut Vec<DiffSegment>, kind: SegmentKind, text: &str) {
    match segments.last_mut() {
        Some(last) if last.kind == kind => last.text.push_str(text),
        _ => segments.push(segment(kind, text)),
    }
}

fn segment(kind: SegmentKind, text: &str) -> DiffSegment {
    DiffSegment {
        kind,
        text: text.to_string(),
    }
}

pub fn word_diff(from: &str, to: &str) -> Vec<DiffSegment> {
    let left = tokens(from);
    let right = tokens(to);
    if left.len() * right.len() > MAX_WORD_CELLS {
        return [
            segment(SegmentKind::Removed, from),
            segment(SegmentKind::Added, to),
        ]
        .into_iter()
        .filter(|segment| !segment.text.is_empty())
        .collect();
    }
    let mut segments = Vec::new();
    for step in align(&left, &right, same_token) {
        let token = step.left.map_or_else(
            || step.right.map_or("", |index| right[index]),
            |index| left[index],
        );
        push_segment(&mut segments, step.kind, token);
    }
    segments
}

fn field_values(block: &ScriptBlock) -> [(&'static str, &str); 4] {
    [
        ("type", block.kind.as_str()),
        ("who", block.who.as_str()),
        ("paren", block.paren.as_str()),
        ("ext", block.ext.as_str()),
    ]
}

fn field_changes(from: &ScriptBlock, to: &ScriptBlock) -> Vec<FieldChange> {
    field_values(from)
        .into_iter()
        .zip(field_values(to))
        .filter(|((_, before), (_, after))| before != after)
        .map(|((field, before), (_, after))| FieldChange {
            field: field.to_string(),
            from: before.to_string(),
            to: after.to_string(),
        })
        .collect()
}

fn whole_row(block: &ScriptBlock, op: DiffOp, kind: SegmentKind) -> DiffRow {
    DiffRow {
        op,
        block: block.clone(),
        segments: vec![segment(kind, &block_text(block))],
        fields: Vec::new(),
    }
}

fn paired_row(from: &ScriptBlock, to: &ScriptBlock) -> DiffRow {
    let before = block_text(from);
    let after = block_text(to);
    let fields = field_changes(from, to);
    if before == after && fields.is_empty() {
        return whole_row(to, DiffOp::Same, SegmentKind::Same);
    }
    let segments = if before == after {
        vec![segment(SegmentKind::Same, &after)]
    } else {
        word_diff(&before, &after)
    };
    DiffRow {
        op: DiffOp::Changed,
        block: to.clone(),
        segments,
        fields,
    }
}

fn step_row(step: &AlignStep, current: &[ScriptBlock], incoming: &[ScriptBlock]) -> DiffRow {
    match (step.left, step.right) {
        (Some(left), Some(right)) => paired_row(&current[left], &incoming[right]),
        (Some(left), None) => whole_row(&current[left], DiffOp::Removed, SegmentKind::Removed),
        (None, Some(right)) => whole_row(&incoming[right], DiffOp::Added, SegmentKind::Added),
        (None, None) => unreachable!("an alignment step always has a side"),
    }
}

fn diff_stats(rows: &[DiffRow]) -> DiffStats {
    let mut stats = DiffStats::default();
    for row in rows {
        match row.op {
            DiffOp::Added => stats.added += 1,
            DiffOp::Removed => stats.removed += 1,
            DiffOp::Changed => stats.changed += 1,
            DiffOp::Same => {}
        }
    }
    stats
}

pub fn push_unchanged(lines: &mut Vec<String>, count: usize) {
    if count > 0 {
        lines.push(format!("= {count} unchanged"));
    }
}

fn row_line(row: &DiffRow) -> String {
    let mark = match row.op {
        DiffOp::Added => '+',
        DiffOp::Removed => '-',
        DiffOp::Changed | DiffOp::Same => '~',
    };
    let text = truncate(&block_text(&row.block), PREVIEW_CHARS);
    let fields: Vec<String> = row.fields.iter().map(field_text).collect();
    let tail = if fields.is_empty() {
        String::new()
    } else {
        format!(" ({})", fields.join("; "))
    };
    format!("{mark} [{}] {text}{tail}", block_label(&row.block))
}

fn block_label(block: &ScriptBlock) -> String {
    let mut label = format!("{} {}", block.kind, block.id);
    if !block.who.is_empty() {
        label.push_str(&format!(" who={}", block.who));
    }
    if !block.ext.is_empty() {
        label.push_str(&format!(" ext={}", block.ext));
    }
    label
}

fn field_text(change: &FieldChange) -> String {
    format!(
        "{} {}→{}",
        change.field,
        truncate(&change.from, PREVIEW_CHARS),
        truncate(&change.to, PREVIEW_CHARS)
    )
}
