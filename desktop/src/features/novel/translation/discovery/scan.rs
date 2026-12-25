use crate::features::novel::translation::discovery::ngrams::count_levels;
use crate::features::novel::translation::discovery::score::Scored;
use crate::features::novel::translation::discovery::score::score_levels;
use crate::features::novel::translation::discovery::units::SourceText;
use std::collections::HashMap;
use std::collections::HashSet;

const MAX_UNITS: usize = 6;
const MIN_COUNT: usize = 5;
const SAMPLE_COUNT: usize = 2;
const SAMPLE_RADIUS: usize = 25;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Candidate {
    pub text: String,
    pub count: usize,
    pub first_seq: i64,
    pub last_seq: i64,
    pub samples: Vec<String>,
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
    let step = scored.starts.len().div_ceil(SAMPLE_COUNT);
    Candidate {
        text,
        count: scored.starts.len(),
        first_seq: seq_at(source, scored.starts[0]),
        last_seq: seq_at(source, scored.starts[scored.starts.len() - 1]),
        samples: scored
            .starts
            .iter()
            .step_by(step)
            .map(|start| sample_at(source, *start, scored.size))
            .collect(),
    }
}

fn sample_at(source: &SourceText, start: usize, size: usize) -> String {
    let first = &source.units[start];
    let last = &source.units[start + size - 1];
    let text = &source.paragraphs[first.paragraph].text;
    let from = text[..first.start]
        .char_indices()
        .rev()
        .take(SAMPLE_RADIUS)
        .last()
        .map_or(first.start, |(offset, _)| offset);
    let to = text[last.end..]
        .char_indices()
        .nth(SAMPLE_RADIUS)
        .map_or(text.len(), |(offset, _)| last.end + offset);
    text[from..to].trim().to_string()
}

fn seq_at(source: &SourceText, start: usize) -> i64 {
    source.paragraphs[source.units[start].paragraph].seq
}
