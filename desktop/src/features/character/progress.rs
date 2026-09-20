use crate::features::character::models::CharacterBook;
use crate::features::project::models::ProjectModuleState;

pub const CHARACTER_MODULE: &str = "character";

pub fn character_progress(book: &CharacterBook) -> ProjectModuleState {
    let total = book.characters.len();
    if total == 0 {
        return ProjectModuleState::idle(CHARACTER_MODULE, 0);
    }
    let done = book
        .characters
        .iter()
        .filter(|character| character.is_complete())
        .count();
    let started = book
        .characters
        .iter()
        .flat_map(|character| &character.outfits)
        .any(|outfit| outfit.has_active_sheet());
    let state = if done == total {
        "done"
    } else if started {
        "doing"
    } else {
        "idle"
    };
    ProjectModuleState {
        id: CHARACTER_MODULE.to_string(),
        state: state.to_string(),
        done,
        total,
        note: format!("{done}/{total} characters"),
    }
}
