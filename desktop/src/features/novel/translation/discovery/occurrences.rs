use std::collections::HashMap;

pub fn count_occurrences<'a>(texts: impl Iterator<Item = &'a str>, terms: &[String]) -> Vec<usize> {
    let terms: Vec<String> = terms
        .iter()
        .map(|term| term.trim().to_lowercase())
        .collect();
    let mut by_first: HashMap<char, Vec<usize>> = HashMap::new();
    for (index, term) in terms.iter().enumerate() {
        if let Some(first) = term.chars().next() {
            by_first.entry(first).or_default().push(index);
        }
    }
    let mut counts = vec![0; terms.len()];
    for text in texts {
        count_in(&text.to_lowercase(), &terms, &by_first, &mut counts);
    }
    counts
}

fn count_in(
    text: &str,
    terms: &[String],
    by_first: &HashMap<char, Vec<usize>>,
    counts: &mut [usize],
) {
    for (offset, first) in text.char_indices() {
        for index in by_first.get(&first).into_iter().flatten() {
            if text[offset..].starts_with(&terms[*index]) {
                counts[*index] += 1;
            }
        }
    }
}
