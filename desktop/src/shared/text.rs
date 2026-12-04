const ELLIPSIS: char = '…';

pub fn truncate(text: &str, limit: usize) -> String {
    if text.chars().count() <= limit {
        return text.to_string();
    }
    let cut: String = text.chars().take(limit).collect();
    format!("{}{ELLIPSIS}", cut.trim_end())
}
