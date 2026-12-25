use std::collections::HashMap;
use unicode_normalization::UnicodeNormalization;
use unicode_normalization::char::is_combining_mark;

const DENSE_RANGES: [(char, char); 14] = [
    ('\u{0E00}', '\u{0EFF}'),
    ('\u{1000}', '\u{109F}'),
    ('\u{1100}', '\u{11FF}'),
    ('\u{1780}', '\u{17FF}'),
    ('\u{3005}', '\u{3007}'),
    ('\u{3041}', '\u{309F}'),
    ('\u{30A1}', '\u{30FA}'),
    ('\u{30FC}', '\u{318F}'),
    ('\u{31F0}', '\u{31FF}'),
    ('\u{3400}', '\u{4DBF}'),
    ('\u{4E00}', '\u{9FFF}'),
    ('\u{AC00}', '\u{D7A3}'),
    ('\u{F900}', '\u{FAFF}'),
    ('\u{20000}', '\u{323AF}'),
];
const APOSTROPHES: [char; 2] = ['\'', '’'];
const CONNECTORS: [char; 5] = ['-', '‐', '·', '・', '･'];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum UnitKind {
    Dense,
    Suffix,
    Word,
}

#[derive(Debug, Clone)]
pub struct Unit {
    pub id: usize,
    pub paragraph: usize,
    pub start: usize,
    pub end: usize,
    pub joined: bool,
    pub number: bool,
    pub upper: Option<bool>,
    kind: UnitKind,
}

#[derive(Debug, Clone)]
pub struct SourceParagraph {
    pub seq: i64,
    pub text: String,
}

#[derive(Debug, Default)]
pub struct SourceText {
    pub units: Vec<Unit>,
    pub paragraphs: Vec<SourceParagraph>,
    vocabulary: HashMap<String, usize>,
}

impl Unit {
    pub fn is_suffix(&self) -> bool {
        self.kind == UnitKind::Suffix
    }
}

impl SourceText {
    pub fn push(&mut self, seq: i64, text: &str) {
        let text: String = text.nfc().collect();
        let paragraph = self.paragraphs.len();
        let first = self.units.len();
        for (start, end, kind) in spans_of(&text) {
            let surface = &text[start..end];
            let next = self.vocabulary.len();
            let id = *self
                .vocabulary
                .entry(surface.to_lowercase())
                .or_insert(next);
            let joined = self.units[first..]
                .last()
                .is_some_and(|previous| is_joined(&text, previous, start, kind));
            self.units.push(Unit {
                id,
                paragraph,
                start,
                end,
                joined,
                number: surface.chars().all(char::is_numeric),
                upper: casing_of(surface),
                kind,
            });
        }
        self.paragraphs.push(SourceParagraph { seq, text });
    }

    pub fn surface(&self, start: usize, size: usize) -> &str {
        let first = &self.units[start];
        let last = &self.units[start + size - 1];
        &self.paragraphs[first.paragraph].text[first.start..last.end]
    }

    pub fn vocabulary_size(&self) -> usize {
        self.vocabulary.len()
    }
}

fn casing_of(surface: &str) -> Option<bool> {
    let first = surface.chars().next()?;
    if first.is_uppercase() {
        Some(true)
    } else if first.is_lowercase() {
        Some(false)
    } else {
        None
    }
}

fn end_of(chars: &[(usize, char)], from: usize, accepts: fn(char) -> bool) -> usize {
    chars[from..]
        .iter()
        .position(|(_, ch)| !accepts(*ch))
        .map_or(chars.len(), |offset| from + offset)
}

fn is_dense(ch: char) -> bool {
    DENSE_RANGES
        .iter()
        .any(|(first, last)| (*first..=*last).contains(&ch))
}

fn is_joined(text: &str, previous: &Unit, start: usize, kind: UnitKind) -> bool {
    let gap = &text[previous.end..start];
    let spaced = previous.kind != UnitKind::Dense
        && kind != UnitKind::Dense
        && gap.chars().all(char::is_whitespace);
    let mut chars = gap.chars();
    let connected = match (chars.next(), chars.next()) {
        (None, _) => true,
        (Some(only), None) => CONNECTORS.contains(&only),
        _ => false,
    };
    spaced || connected
}

fn is_letter(ch: char) -> bool {
    ch.is_alphabetic() && !is_dense(ch)
}

fn is_word(ch: char) -> bool {
    ch.is_alphanumeric() && !is_dense(ch)
}

fn is_word_part(ch: char) -> bool {
    is_word(ch) || is_combining_mark(ch)
}

fn spans_of(text: &str) -> Vec<(usize, usize, UnitKind)> {
    let chars: Vec<(usize, char)> = text.char_indices().collect();
    let mut spans = Vec::new();
    let mut index = 0;
    while index < chars.len() {
        let (start, ch) = chars[index];
        let after_word = index > 0 && is_word_part(chars[index - 1].1);
        let before_letter = chars
            .get(index + 1)
            .is_some_and(|(_, next)| is_letter(*next));
        let (kind, end) = if is_dense(ch) {
            (
                UnitKind::Dense,
                end_of(&chars, index + 1, is_combining_mark),
            )
        } else if APOSTROPHES.contains(&ch) && after_word && before_letter {
            (UnitKind::Suffix, end_of(&chars, index + 1, is_word_part))
        } else if is_word(ch) {
            (UnitKind::Word, end_of(&chars, index + 1, is_word_part))
        } else {
            index += 1;
            continue;
        };
        let stop = chars.get(end).map_or(text.len(), |(offset, _)| *offset);
        spans.push((start, stop, kind));
        index = end;
    }
    spans
}
