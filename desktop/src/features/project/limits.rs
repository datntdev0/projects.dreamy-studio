use crate::features::project::models::ProjectError;
use crate::features::project::models::ProjectResult;
use crate::features::scripting::files::require_safe_id;
use std::collections::BTreeSet;

pub fn require_count(label: &str, count: usize, max: usize) -> ProjectResult<()> {
    if count > max {
        return Err(ProjectError::invalid(format!(
            "{count} {label} exceed the limit of {max}"
        )));
    }
    Ok(())
}

pub fn require_unique_ids<'a>(
    label: &str,
    ids: impl Iterator<Item = &'a String>,
) -> ProjectResult<BTreeSet<&'a str>> {
    let mut seen = BTreeSet::new();
    for id in ids {
        require_safe_id(label, id)?;
        if !seen.insert(id.as_str()) {
            return Err(ProjectError::invalid(format!(
                "{label} id {id:?} is duplicated"
            )));
        }
    }
    Ok(seen)
}
