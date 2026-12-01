use crate::features::project::models::ProjectModuleState;
use crate::features::storyboard::models::BoardFile;
use crate::features::storyboard::models::StoryboardScene;

pub const STORYBOARD_MODULE: &str = "storyboard";

pub fn storyboard_progress<'a>(
    unit_ids: impl Iterator<Item = &'a str>,
    board: &BoardFile,
) -> ProjectModuleState {
    let chapters: Vec<&[StoryboardScene]> = unit_ids
        .map(|id| board.chapters.get(id).map_or(&[][..], Vec::as_slice))
        .collect();
    let total = chapters.len();
    let done = chapters
        .iter()
        .filter(|scenes| is_chapter_done(scenes))
        .count();
    let started = chapters.iter().any(|scenes| !scenes.is_empty());
    let state = if !started {
        "idle"
    } else if done == total {
        "done"
    } else {
        "doing"
    };
    ProjectModuleState {
        id: STORYBOARD_MODULE.to_string(),
        state: state.to_string(),
        done,
        total,
        note: format!("{done}/{total} chapters"),
    }
}

fn is_chapter_done(scenes: &[StoryboardScene]) -> bool {
    !scenes.is_empty() && scenes.iter().all(StoryboardScene::is_complete)
}
