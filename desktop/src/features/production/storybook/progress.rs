use crate::features::production::storybook::models::StorybookChapter;
use crate::features::project::models::ProjectModuleState;

pub const STORYBOOK_MODULE: &str = "storybook";

pub fn storybook_progress(chapters: &[StorybookChapter]) -> ProjectModuleState {
    let total = chapters.len();
    let done = chapters
        .iter()
        .filter(|chapter| chapter.is_complete())
        .count();
    let started = chapters.iter().any(|chapter| !chapter.beats.is_empty());
    let state = if !started {
        "idle"
    } else if done == total {
        "done"
    } else {
        "doing"
    };
    ProjectModuleState {
        id: STORYBOOK_MODULE.to_string(),
        state: state.to_string(),
        done,
        total,
        note: format!("{done}/{total} chapters"),
    }
}
