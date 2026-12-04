use crate::features::preproduction::scripting::files::require_safe_id;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use std::collections::BTreeSet;

pub fn require_count(label: &str, count: usize, max: usize) -> AppResult<()> {
    if count > max {
        return Err(AppError::invalid(format!(
            "{count} {label} exceed the limit of {max}"
        )));
    }
    Ok(())
}

pub fn require_unique_ids<'a>(
    label: &str,
    ids: impl Iterator<Item = &'a String>,
) -> AppResult<BTreeSet<&'a str>> {
    let mut seen = BTreeSet::new();
    for id in ids {
        require_safe_id(label, id)?;
        if !seen.insert(id.as_str()) {
            return Err(AppError::invalid(format!(
                "{label} id {id:?} is duplicated"
            )));
        }
    }
    Ok(seen)
}
