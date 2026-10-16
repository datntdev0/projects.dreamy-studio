use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::preproduction::scripting::diff::DiffOp;
use crate::features::preproduction::scripting::diff::DiffSegment;
use crate::features::preproduction::scripting::diff::DiffStats;
use crate::features::preproduction::scripting::diff::FieldChange;
use crate::features::preproduction::scripting::diff::SegmentKind;
use crate::features::preproduction::scripting::diff::push_unchanged;
use crate::features::preproduction::scripting::diff::word_diff;
use crate::features::production::storybook::models::Beat;
use crate::features::production::storybook::models::BeatDraft;
use crate::features::production::storybook::rules::BEAT_SHOTS;
use crate::features::production::storybook::rules::MAX_BEAT_CHARACTERS;
use crate::features::production::storybook::rules::base_variant;
use crate::features::production::storybook::rules::foreign_variants;
use crate::features::production::storybook::rules::has_image;
use crate::features::production::storybook::rules::outfit_gaps;
use crate::features::production::storybook::timing::ChapterTiming;
use crate::shared::text::truncate;
use serde::Deserialize;
use serde::Serialize;
use std::collections::BTreeMap;
use std::collections::HashSet;

const PREVIEW_CHARS: usize = 60;
const SHOT_FIELD: &str = "shot";
const CHARACTERS_FIELD: &str = "characters";
const LOCATION_FIELD: &str = "location";
const VARIANTS_FIELD: &str = "variants";
const NONE_TEXT: &str = "none";
const NULL_TEXT: &str = "null";
const ADDED_ORDER: u8 = 1;
const REMOVED_ORDER: u8 = 0;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorybookDiffRow {
    pub op: DiffOp,
    pub no: u32,
    pub from: String,
    pub to: String,
    pub shot: String,
    pub cast: Vec<String>,
    pub place: Option<String>,
    pub picture: bool,
    pub prompt: String,
    pub segments: Vec<DiffSegment>,
    pub fields: Vec<FieldChange>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorybookDiff {
    pub stats: DiffStats,
    pub rows: Vec<StorybookDiffRow>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorybookProposal {
    pub project_id: i64,
    pub unit_id: String,
    pub unit_no: i64,
    pub unit_title: String,
    pub summary: String,
    pub diff: StorybookDiff,
    #[serde(default)]
    pub incoming: Vec<BeatDraft>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BeatIssue {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub index: Option<usize>,
    pub error: String,
}

impl BeatIssue {
    pub fn general(error: impl Into<String>) -> Self {
        Self {
            index: None,
            error: error.into(),
        }
    }

    fn at(index: usize, error: impl Into<String>) -> Self {
        Self {
            index: Some(index),
            error: error.into(),
        }
    }
}

struct Ranked {
    at: usize,
    order: u8,
    row: StorybookDiffRow,
}

pub fn beat_issues(
    drafts: &[BeatDraft],
    timing: &ChapterTiming,
    lookbook: &[LookbookEntry],
) -> Vec<BeatIssue> {
    if timing.blocks.is_empty() {
        return vec![BeatIssue::general(
            "the unit has no finished audio yet, so it has no voiced block to cut into beats",
        )];
    }
    if drafts.is_empty() {
        return vec![BeatIssue::general("send at least one beat")];
    }
    let mut next = 0;
    let mut issues = Vec::new();
    for (index, draft) in drafts.iter().enumerate() {
        issues.extend(range_issue(index, draft, timing, &mut next));
        issues.extend(content_issues(index, draft, lookbook));
    }
    if let Some(missed) = timing.blocks.get(next) {
        issues.push(BeatIssue::general(format!(
            "the beats stop before the end of the unit: block {} and the blocks after it are in no beat",
            missed.id
        )));
    }
    issues
}

pub fn issues_text(issues: &[BeatIssue]) -> String {
    issues.iter().map(issue_text).collect::<Vec<_>>().join("; ")
}

pub fn preview(diff: &StorybookDiff) -> Vec<String> {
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

pub fn storybook_diff(
    current: &[Beat],
    incoming: &[BeatDraft],
    timing: &ChapterTiming,
    lookbook: &[LookbookEntry],
) -> StorybookDiff {
    let mut ranked: Vec<Ranked> = incoming
        .iter()
        .enumerate()
        .map(|(index, draft)| incoming_row(index, draft, current, timing, lookbook))
        .collect();
    ranked.extend(
        current
            .iter()
            .filter(|beat| !incoming.iter().any(|draft| same_range(beat, draft)))
            .map(|beat| removed_row(beat, timing, lookbook)),
    );
    ranked.sort_by_key(|item| (item.at, item.order));
    let rows: Vec<StorybookDiffRow> = ranked.into_iter().map(|item| item.row).collect();
    StorybookDiff {
        stats: diff_stats(&rows),
        rows,
    }
}

pub fn trimmed_beats(drafts: Vec<BeatDraft>) -> Vec<BeatDraft> {
    drafts.into_iter().map(trimmed_beat).collect()
}

pub fn with_base_locations(drafts: Vec<BeatDraft>, lookbook: &[LookbookEntry]) -> Vec<BeatDraft> {
    drafts
        .into_iter()
        .map(|draft| with_base_location(draft, lookbook))
        .collect()
}

fn added_row(no: u32, draft: &BeatDraft, lookbook: &[LookbookEntry]) -> StorybookDiffRow {
    StorybookDiffRow {
        op: DiffOp::Added,
        no,
        from: draft.from.clone(),
        to: draft.to.clone(),
        shot: draft.shot.clone(),
        cast: names_of(lookbook, &draft.characters),
        place: draft.location.as_deref().map(|id| name_of(lookbook, id)),
        picture: false,
        prompt: draft.prompt.clone(),
        segments: vec![segment(SegmentKind::Added, &draft.prompt)],
        fields: Vec::new(),
    }
}

fn change(field: &str, from: String, to: String) -> Option<FieldChange> {
    (from != to).then(|| FieldChange {
        field: field.to_string(),
        from,
        to,
    })
}

fn character_issues(index: usize, draft: &BeatDraft, lookbook: &[LookbookEntry]) -> Vec<BeatIssue> {
    let mut issues = Vec::new();
    if draft.characters.len() > MAX_BEAT_CHARACTERS {
        issues.push(BeatIssue::at(
            index,
            format!("`characters` lists at most {MAX_BEAT_CHARACTERS} characters"),
        ));
    }
    let mut seen = HashSet::new();
    for id in &draft.characters {
        if !seen.insert(id.as_str()) {
            issues.push(BeatIssue::at(
                index,
                format!("`characters` lists {id} twice"),
            ));
        }
        issues.extend(kind_issue(
            index,
            CHARACTERS_FIELD,
            id,
            LookbookKind::Character,
            lookbook,
        ));
    }
    issues
}

fn content_issues(index: usize, draft: &BeatDraft, lookbook: &[LookbookEntry]) -> Vec<BeatIssue> {
    let mut issues = Vec::new();
    if !BEAT_SHOTS.contains(&draft.shot.as_str()) {
        issues.push(BeatIssue::at(
            index,
            format!("`shot` must be one of {}", BEAT_SHOTS.join(", ")),
        ));
    }
    issues.extend(character_issues(index, draft, lookbook));
    if let Some(id) = &draft.location {
        issues.extend(kind_issue(
            index,
            LOCATION_FIELD,
            id,
            LookbookKind::Location,
            lookbook,
        ));
    }
    issues.extend(variant_issues(index, draft, lookbook));
    if draft.prompt.is_empty() {
        issues.push(BeatIssue::at(index, "`prompt` must not be empty"));
    }
    issues
}

fn count_op(rows: &[StorybookDiffRow], op: DiffOp) -> i64 {
    rows.iter().filter(|row| row.op == op).count() as i64
}

fn diff_stats(rows: &[StorybookDiffRow]) -> DiffStats {
    DiffStats {
        added: count_op(rows, DiffOp::Added),
        removed: count_op(rows, DiffOp::Removed),
        changed: count_op(rows, DiffOp::Changed),
    }
}

fn field_changes(beat: &Beat, draft: &BeatDraft, lookbook: &[LookbookEntry]) -> Vec<FieldChange> {
    [
        change(SHOT_FIELD, beat.shot.clone(), draft.shot.clone()),
        change(
            CHARACTERS_FIELD,
            list_text(&names_of(lookbook, &beat.characters)),
            list_text(&names_of(lookbook, &draft.characters)),
        ),
        change(
            LOCATION_FIELD,
            place_text(lookbook, beat.location.as_deref()),
            place_text(lookbook, draft.location.as_deref()),
        ),
        change(
            VARIANTS_FIELD,
            variants_text(lookbook, &beat.variants),
            variants_text(lookbook, &draft.variants),
        ),
    ]
    .into_iter()
    .flatten()
    .collect()
}

fn incoming_row(
    index: usize,
    draft: &BeatDraft,
    current: &[Beat],
    timing: &ChapterTiming,
    lookbook: &[LookbookEntry],
) -> Ranked {
    let no = index as u32 + 1;
    let row = match current.iter().find(|beat| same_range(beat, draft)) {
        Some(beat) => kept_row(no, beat, draft, lookbook),
        None => added_row(no, draft, lookbook),
    };
    Ranked {
        at: position(timing, &draft.from),
        order: ADDED_ORDER,
        row,
    }
}

fn is_shown(draft: &BeatDraft, entry_id: &str) -> bool {
    draft.characters.iter().any(|id| id == entry_id) || draft.location.as_deref() == Some(entry_id)
}

fn issue_text(issue: &BeatIssue) -> String {
    match issue.index {
        Some(index) => format!("beat {}: {}", index + 1, issue.error),
        None => issue.error.clone(),
    }
}

fn kept_row(
    no: u32,
    beat: &Beat,
    draft: &BeatDraft,
    lookbook: &[LookbookEntry],
) -> StorybookDiffRow {
    let fields = field_changes(beat, draft, lookbook);
    let before = beat.prompt.trim();
    let same = fields.is_empty() && before == draft.prompt;
    let segments = if before == draft.prompt {
        vec![segment(SegmentKind::Same, &draft.prompt)]
    } else {
        word_diff(before, &draft.prompt)
    };
    StorybookDiffRow {
        op: if same { DiffOp::Same } else { DiffOp::Changed },
        picture: has_image(beat),
        segments,
        fields,
        ..added_row(no, draft, lookbook)
    }
}

fn kind_issue(
    index: usize,
    field: &str,
    id: &str,
    kind: LookbookKind,
    lookbook: &[LookbookEntry],
) -> Option<BeatIssue> {
    let known = lookbook
        .iter()
        .any(|entry| entry.id == id && entry.kind == kind);
    (!known).then(|| {
        BeatIssue::at(
            index,
            format!(
                "`{field}` has {id}, which is no {} id of the lookbook",
                kind_name(kind)
            ),
        )
    })
}

fn kind_name(kind: LookbookKind) -> &'static str {
    match kind {
        LookbookKind::Character => "character",
        LookbookKind::Location => "location",
        LookbookKind::Artifact => "artifact",
    }
}

fn list_text(items: &[String]) -> String {
    if items.is_empty() {
        NONE_TEXT.to_string()
    } else {
        items.join(", ")
    }
}

fn name_of(lookbook: &[LookbookEntry], id: &str) -> String {
    lookbook
        .iter()
        .find(|entry| entry.id == id)
        .map_or_else(|| id.to_string(), |entry| entry.name.clone())
}

fn names_of(lookbook: &[LookbookEntry], ids: &[String]) -> Vec<String> {
    ids.iter().map(|id| name_of(lookbook, id)).collect()
}

fn place_text(lookbook: &[LookbookEntry], id: Option<&str>) -> String {
    id.map_or_else(|| NONE_TEXT.to_string(), |id| name_of(lookbook, id))
}

fn position(timing: &ChapterTiming, block_id: &str) -> usize {
    timing.position(block_id).unwrap_or(usize::MAX)
}

fn range_issue(
    index: usize,
    draft: &BeatDraft,
    timing: &ChapterTiming,
    next: &mut usize,
) -> Option<BeatIssue> {
    let (Some(first), Some(last)) = (timing.position(&draft.from), timing.position(&draft.to))
    else {
        return Some(BeatIssue::at(
            index,
            format!(
                "`from` {} and `to` {} must be ids of voiced blocks of the unit",
                draft.from, draft.to
            ),
        ));
    };
    if last < first {
        return Some(BeatIssue::at(index, "`to` comes before `from`"));
    }
    let expected = *next;
    *next = last + 1;
    if first == expected {
        return None;
    }
    let wanted = timing.blocks.get(expected).map_or(
        "no block, the previous beat already ends the unit",
        |block| block.id.as_str(),
    );
    Some(BeatIssue::at(
        index,
        format!(
            "must start right after the previous beat, at {wanted}: the beats cover every block once, in order"
        ),
    ))
}

fn removed_row(beat: &Beat, timing: &ChapterTiming, lookbook: &[LookbookEntry]) -> Ranked {
    let row = StorybookDiffRow {
        op: DiffOp::Removed,
        no: beat.no,
        from: beat.from.clone(),
        to: beat.to.clone(),
        shot: beat.shot.clone(),
        cast: names_of(lookbook, &beat.characters),
        place: beat.location.as_deref().map(|id| name_of(lookbook, id)),
        picture: has_image(beat),
        prompt: beat.prompt.trim().to_string(),
        segments: vec![segment(SegmentKind::Removed, beat.prompt.trim())],
        fields: Vec::new(),
    };
    Ranked {
        at: position(timing, &beat.from),
        order: REMOVED_ORDER,
        row,
    }
}

fn row_line(row: &StorybookDiffRow) -> String {
    let mark = match row.op {
        DiffOp::Added => '+',
        DiffOp::Removed => '-',
        DiffOp::Changed | DiffOp::Same => '~',
    };
    let mut line = format!(
        "{mark} [beat {} {}–{} {} · {}] {}",
        row.no,
        row.from,
        row.to,
        row.shot,
        list_text(&row.cast),
        truncate(&row.prompt, PREVIEW_CHARS)
    );
    if !row.fields.is_empty() {
        let changes: Vec<String> = row
            .fields
            .iter()
            .map(|field| format!("{} {}→{}", field.field, field.from, field.to))
            .collect();
        line.push_str(&format!(" ({})", changes.join("; ")));
    }
    if row.op == DiffOp::Removed && row.picture {
        line.push_str(" (drops its picture)");
    }
    line
}

fn same_range(beat: &Beat, draft: &BeatDraft) -> bool {
    beat.from == draft.from && beat.to == draft.to
}

fn segment(kind: SegmentKind, text: &str) -> DiffSegment {
    DiffSegment {
        kind,
        text: text.to_string(),
    }
}

fn trimmed_beat(draft: BeatDraft) -> BeatDraft {
    BeatDraft {
        from: draft.from.trim().to_string(),
        to: draft.to.trim().to_string(),
        shot: draft.shot.trim().to_lowercase(),
        characters: draft
            .characters
            .iter()
            .map(|id| id.trim().to_string())
            .collect(),
        location: draft
            .location
            .map(|id| id.trim().to_string())
            .filter(|id| !id.is_empty() && id != NULL_TEXT),
        variants: draft
            .variants
            .into_iter()
            .map(|(entry, variant)| (entry.trim().to_string(), variant.trim().to_string()))
            .collect(),
        prompt: draft.prompt.trim().to_string(),
    }
}

fn variant_issues(index: usize, draft: &BeatDraft, lookbook: &[LookbookEntry]) -> Vec<BeatIssue> {
    let mut issues: Vec<BeatIssue> = draft
        .variants
        .keys()
        .filter(|entry| !is_shown(draft, entry))
        .map(|entry| {
            BeatIssue::at(
                index,
                format!("`variants` has {entry}, which is not in `characters` or `location`"),
            )
        })
        .collect();
    let foreign = foreign_variants(&draft.variants, lookbook);
    if !foreign.is_empty() {
        issues.push(BeatIssue::at(
            index,
            format!(
                "`variants` has {}: each variant id must belong to its entry",
                foreign.join(", ")
            ),
        ));
    }
    issues.extend(outfit_issues(index, draft, lookbook));
    issues
}

fn outfit_issues(index: usize, draft: &BeatDraft, lookbook: &[LookbookEntry]) -> Vec<BeatIssue> {
    let gaps = outfit_gaps(lookbook, &draft.characters, &draft.variants);
    let mut issues = Vec::new();
    if !gaps.unchosen.is_empty() {
        issues.push(BeatIssue::at(
            index,
            format!(
                "`variants` must give {} an outfit variant: a character never appears in the base look",
                gaps.unchosen.join(", ")
            ),
        ));
    }
    if !gaps.missing.is_empty() {
        issues.push(BeatIssue::at(
            index,
            format!(
                "{} has no outfit variant in the lookbook: add one with the project-lookbook toolset first",
                gaps.missing.join(", ")
            ),
        ));
    }
    issues
}

fn variant_label(lookbook: &[LookbookEntry], entry_id: &str, variant_id: &str) -> String {
    let Some(entry) = lookbook.iter().find(|entry| entry.id == entry_id) else {
        return format!("{entry_id}={variant_id}");
    };
    let variant = entry
        .variants
        .iter()
        .find(|variant| variant.id == variant_id)
        .map_or(variant_id, |variant| variant.name.as_str());
    format!("{}: {variant}", entry.name)
}

fn variants_text(lookbook: &[LookbookEntry], variants: &BTreeMap<String, String>) -> String {
    let items: Vec<String> = variants
        .iter()
        .map(|(entry_id, variant_id)| variant_label(lookbook, entry_id, variant_id))
        .collect();
    list_text(&items)
}

fn with_base_location(mut draft: BeatDraft, lookbook: &[LookbookEntry]) -> BeatDraft {
    let Some(entry_id) = draft.location.clone() else {
        return draft;
    };
    let base = lookbook
        .iter()
        .find(|entry| entry.id == entry_id)
        .and_then(base_variant);
    if let (Some(variant), false) = (base, draft.variants.contains_key(&entry_id)) {
        draft.variants.insert(entry_id, variant.id.clone());
    }
    draft
}
