use crate::mcp::tools::helpers::args::optional_int;
use serde_json::Value;
use serde_json::json;

pub const PAGE_PARAGRAPHS: usize = 200;

pub(in crate::mcp::tools) fn page_bounds(
    total: usize,
    from: Option<i64>,
    to: Option<i64>,
) -> (usize, usize) {
    if total == 0 {
        return (1, 0);
    }
    let start = clamp_position(from.unwrap_or(1), 1, total);
    let wanted = clamp_position(to.unwrap_or(total as i64), start, total);
    (start, wanted.min(start + PAGE_PARAGRAPHS - 1))
}

fn clamp_position(value: i64, low: usize, high: usize) -> usize {
    value.clamp(low as i64, high as i64) as usize
}

pub(in crate::mcp::tools) fn next_position(end: usize, total: usize) -> Value {
    if end < total {
        json!(end + 1)
    } else {
        Value::Null
    }
}

pub(in crate::mcp::tools) fn offset_limit(
    args: &Value,
    page: usize,
    max_page: usize,
) -> Result<(usize, usize), String> {
    let offset = optional_int(args, "offset")?.unwrap_or(0).max(0) as usize;
    let limit =
        optional_int(args, "limit")?.map_or(page, |value| value.clamp(1, max_page as i64) as usize);
    Ok((offset, limit))
}

pub(in crate::mcp::tools) fn next_offset(end: usize, total: usize) -> Value {
    if end < total { json!(end) } else { Value::Null }
}
