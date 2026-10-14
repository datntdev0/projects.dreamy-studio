use crate::features::production::storybook::models::Beat;
use crate::features::production::storybook::models::BeatDraft;
use crate::features::production::storybook::models::BeatSheet;
use crate::features::production::storybook::rules::scene_id;
use crate::features::production::storybook::timing::ChapterTiming;
use std::collections::BTreeMap;

struct Span {
    first: usize,
    last: usize,
    draft: BeatDraft,
}

pub fn build_sheet(
    chapter_id: &str,
    beat_seconds: u32,
    timing: &ChapterTiming,
    drafts: Vec<BeatDraft>,
    previous: &[Beat],
) -> Option<BeatSheet> {
    let spans = repair(resolve_all(drafts, timing), timing.blocks.len());
    if spans.is_empty() {
        return None;
    }
    let mut beats = build_beats(chapter_id, timing, spans);
    keep_images(&mut beats, previous);
    Some(BeatSheet {
        chapter_id: chapter_id.to_string(),
        beat_seconds,
        total_ms: timing.total_ms,
        beats,
    })
}

fn resolve(draft: BeatDraft, timing: &ChapterTiming) -> Option<Span> {
    let first = timing.position(&draft.from)?;
    let last = timing.position(&draft.to)?;
    Some(Span {
        first: first.min(last),
        last: first.max(last),
        draft,
    })
}

fn resolve_all(drafts: Vec<BeatDraft>, timing: &ChapterTiming) -> Vec<Span> {
    drafts
        .into_iter()
        .filter_map(|draft| resolve(draft, timing))
        .collect()
}

fn close_gap(kept: &mut [Span], span: &mut Span) {
    match kept.last_mut() {
        Some(previous) => previous.last = span.first - 1,
        None => span.first = 0,
    }
}

fn repair(mut spans: Vec<Span>, block_count: usize) -> Vec<Span> {
    spans.sort_by_key(|span| span.first);
    let mut kept: Vec<Span> = Vec::new();
    for mut span in spans {
        let next = kept.last().map_or(0, |previous| previous.last + 1);
        if span.last < next {
            continue;
        }
        if span.first < next {
            span.first = next;
        } else if span.first > next {
            close_gap(&mut kept, &mut span);
        }
        kept.push(span);
    }
    if let Some(last) = kept.last_mut() {
        last.last = block_count - 1;
    }
    kept
}

fn beat_of(chapter_id: &str, timing: &ChapterTiming, no: u32, span: Span) -> Beat {
    let start_ms = if no == 1 {
        0
    } else {
        timing.blocks[span.first].start_ms
    };
    Beat {
        no,
        scene_id: scene_id(chapter_id, no),
        from: timing.blocks[span.first].id.clone(),
        to: timing.blocks[span.last].id.clone(),
        start_ms,
        end_ms: 0,
        variants: attached_variants(&span.draft),
        shot: span.draft.shot,
        characters: span.draft.characters,
        location: span
            .draft
            .location
            .filter(|id| !id.trim().is_empty() && id != "null"),
        prompt: span.draft.prompt,
        image: None,
    }
}

fn attached_variants(draft: &BeatDraft) -> BTreeMap<String, String> {
    draft
        .variants
        .iter()
        .filter(|(entry, variant)| {
            !variant.trim().is_empty()
                && (draft.characters.contains(entry) || draft.location.as_ref() == Some(entry))
        })
        .map(|(entry, variant)| (entry.clone(), variant.clone()))
        .collect()
}

fn close_ends(beats: &mut [Beat], total_ms: i64) {
    let ends: Vec<i64> = beats
        .iter()
        .skip(1)
        .map(|beat| beat.start_ms)
        .chain(std::iter::once(total_ms))
        .collect();
    for (beat, end_ms) in beats.iter_mut().zip(ends) {
        beat.end_ms = end_ms;
    }
}

fn build_beats(chapter_id: &str, timing: &ChapterTiming, spans: Vec<Span>) -> Vec<Beat> {
    let mut beats: Vec<Beat> = spans
        .into_iter()
        .zip(1..)
        .map(|(span, no)| beat_of(chapter_id, timing, no, span))
        .collect();
    close_ends(&mut beats, timing.total_ms);
    beats
}

fn keep_images(beats: &mut [Beat], previous: &[Beat]) {
    for beat in beats {
        beat.image = previous
            .iter()
            .find(|old| old.from == beat.from && old.to == beat.to)
            .and_then(|old| old.image.clone());
    }
}

#[cfg(test)]
#[path = "../../../../test/features/production/storybook/beats.test.rs"]
mod tests;
