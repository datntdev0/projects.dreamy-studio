use std::ops::Range;

const CLOSERS: [char; 13] = [
    '"', '\'', '”', '’', '」', '』', '）', ')', '】', '》', '〉', ']', '»',
];
const FULL_STOP: char = '.';
const TERMINATORS: [char; 7] = ['。', '！', '？', '!', '?', '．', '｡'];

pub fn sentence_ranges(text: &str) -> Vec<Range<usize>> {
    let mut ranges = Vec::new();
    let mut start = 0;
    let mut chars = text.char_indices().peekable();
    while let Some((_, ch)) = chars.next() {
        if !is_terminator(ch) {
            continue;
        }
        let mut stopped = ch != FULL_STOP;
        while let Some((_, next)) = chars.next_if(|(_, next)| is_tail(*next)) {
            stopped |= TERMINATORS.contains(&next);
        }
        let end = chars.peek().map_or(text.len(), |(offset, _)| *offset);
        if stopped || text[end..].chars().next().is_none_or(char::is_whitespace) {
            ranges.extend(trimmed_range(text, start..end));
            start = end;
        }
    }
    ranges.extend(trimmed_range(text, start..text.len()));
    ranges
}

fn is_tail(ch: char) -> bool {
    is_terminator(ch) || CLOSERS.contains(&ch)
}

fn is_terminator(ch: char) -> bool {
    ch == FULL_STOP || TERMINATORS.contains(&ch)
}

fn trimmed_range(text: &str, range: Range<usize>) -> Option<Range<usize>> {
    let sentence = &text[range.clone()];
    let start = range.start + sentence.len() - sentence.trim_start().len();
    let end = range.start + sentence.trim_end().len();
    (start < end).then_some(start..end)
}
