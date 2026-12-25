use crate::features::novel::translation::discovery::ngrams::count_levels;
use crate::features::novel::translation::discovery::score::Scored;
use crate::features::novel::translation::discovery::score::score_levels;
use crate::features::novel::translation::discovery::sentences::sentence_ranges;
use crate::features::novel::translation::discovery::units::SourceText;
use std::collections::HashMap;
use std::collections::HashSet;

const CUT_MARK: &str = "…";
const MAX_UNITS: usize = 6;
const MIN_COUNT: usize = 5;
const QUOTE_COUNT: usize = 2;
const QUOTE_SIDE_LIMIT: usize = 120;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Candidate {
    pub text: String,
    pub count: usize,
    pub first_seq: i64,
    pub last_seq: i64,
    pub quotes: Vec<String>,
}

pub fn find_candidates(
    source: &SourceText,
    skipped: &HashSet<String>,
    limit: usize,
) -> Vec<Candidate> {
    let levels = count_levels(
        &source.units,
        source.vocabulary_size(),
        MAX_UNITS,
        MIN_COUNT,
    );
    score_levels(&source.units, &levels)
        .iter()
        .map(|scored| (common_surface(source, scored), scored))
        .filter(|(text, _)| !skipped.contains(&text.to_lowercase()))
        .take(limit)
        .map(|(text, scored)| describe(source, text, scored))
        .collect()
}

fn common_surface(source: &SourceText, scored: &Scored) -> String {
    let mut counts: HashMap<&str, usize> = HashMap::new();
    let mut best = source.surface(scored.starts[0], scored.size);
    for start in scored.starts {
        let surface = source.surface(*start, scored.size);
        *counts.entry(surface).or_default() += 1;
        if counts[surface] > counts.get(best).copied().unwrap_or_default() {
            best = surface;
        }
    }
    best.to_string()
}

fn describe(source: &SourceText, text: String, scored: &Scored) -> Candidate {
    let step = scored.starts.len().div_ceil(QUOTE_COUNT);
    Candidate {
        text,
        count: scored.starts.len(),
        first_seq: seq_at(source, scored.starts[0]),
        last_seq: seq_at(source, scored.starts[scored.starts.len() - 1]),
        quotes: scored
            .starts
            .iter()
            .step_by(step)
            .map(|start| quote_at(source, *start, scored.size))
            .collect(),
    }
}

fn quote_at(source: &SourceText, start: usize, size: usize) -> String {
    let first = &source.units[start];
    let last = &source.units[start + size - 1];
    let text = &source.paragraphs[first.paragraph].text;
    let before = text_before(source, first.paragraph, first.start);
    let after = text_after(source, first.paragraph, last.end);
    format!(
        "{}{}{}",
        keep_end(before.trim_start()),
        &text[first.start..last.end],
        keep_start(after.trim_end())
    )
}

fn text_before(source: &SourceText, paragraph: usize, end: usize) -> String {
    let text = &source.paragraphs[paragraph].text;
    let ranges = sentence_ranges(text);
    let current = ranges
        .iter()
        .rposition(|range| range.start <= end)
        .unwrap_or_default();
    if let Some(previous) = current.checked_sub(1) {
        return text[ranges[previous].start..end].to_string();
    }
    let neighbor = paragraph
        .checked_sub(1)
        .and_then(|index| neighbor_text(source, paragraph, index))
        .and_then(|text| sentence_ranges(text).pop().map(|range| &text[range]))
        .unwrap_or_default();
    format!("{neighbor} {}", &text[..end])
}

fn text_after(source: &SourceText, paragraph: usize, start: usize) -> String {
    let text = &source.paragraphs[paragraph].text;
    let ranges = sentence_ranges(text);
    let current = ranges
        .iter()
        .position(|range| range.end >= start)
        .unwrap_or_default();
    if let Some(next) = ranges.get(current + 1) {
        return text[start..next.end].to_string();
    }
    let neighbor = neighbor_text(source, paragraph, paragraph + 1)
        .and_then(|text| {
            sentence_ranges(text)
                .into_iter()
                .next()
                .map(|range| &text[range])
        })
        .unwrap_or_default();
    format!("{} {neighbor}", &text[start..])
}

fn neighbor_text(source: &SourceText, paragraph: usize, index: usize) -> Option<&str> {
    source
        .paragraphs
        .get(index)
        .filter(|neighbor| neighbor.seq == source.paragraphs[paragraph].seq)
        .map(|neighbor| neighbor.text.as_str())
}

fn keep_end(text: &str) -> String {
    match text.char_indices().rev().nth(QUOTE_SIDE_LIMIT) {
        Some((offset, ch)) => format!("{CUT_MARK}{}", &text[offset + ch.len_utf8()..]),
        None => text.to_string(),
    }
}

fn keep_start(text: &str) -> String {
    match text.char_indices().nth(QUOTE_SIDE_LIMIT) {
        Some((offset, _)) => format!("{}{CUT_MARK}", &text[..offset]),
        None => text.to_string(),
    }
}

fn seq_at(source: &SourceText, start: usize) -> i64 {
    source.paragraphs[source.units[start].paragraph].seq
}
