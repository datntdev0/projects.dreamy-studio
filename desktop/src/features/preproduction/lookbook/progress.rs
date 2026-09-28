use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::project::models::ProjectModuleState;

pub const LOOKBOOK_MODULE: &str = "lookbook";

pub fn lookbook_progress(book: &LookbookBook) -> ProjectModuleState {
    let variants: Vec<_> = book
        .entries
        .iter()
        .flat_map(|entry| &entry.variants)
        .collect();
    let total = variants.len();
    if total == 0 {
        return ProjectModuleState::idle(LOOKBOOK_MODULE, 0);
    }
    let done = variants
        .iter()
        .filter(|variant| variant.has_version())
        .count();
    let state = if done == total {
        "done"
    } else if done > 0 {
        "doing"
    } else {
        "idle"
    };
    ProjectModuleState {
        id: LOOKBOOK_MODULE.to_string(),
        state: state.to_string(),
        done,
        total,
        note: format!("{done}/{total} variants"),
    }
}
