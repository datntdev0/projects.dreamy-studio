use crate::features::character::models::Character;
use crate::features::character::models::CharacterBook;
use crate::features::character::models::CharacterOutfit;
use crate::features::project::limits::require_count;
use crate::features::project::limits::require_unique_ids;
use crate::features::project::models::ProjectError;
use crate::features::project::models::ProjectResult;

const MAX_CHARACTERS: usize = 500;
const MAX_OUTFITS: usize = 50;
const MAX_VERSIONS: usize = 200;

pub fn require_valid_book(book: &CharacterBook) -> ProjectResult<()> {
    if book.style.trim().is_empty() {
        return Err(ProjectError::invalid("character style must not be empty"));
    }
    require_count("characters", book.characters.len(), MAX_CHARACTERS)?;
    require_unique_ids("character", book.characters.iter().map(|c| &c.id))?;
    book.characters.iter().try_for_each(require_valid_character)
}

fn require_valid_character(character: &Character) -> ProjectResult<()> {
    let label = format!("outfits on character {:?}", character.id);
    require_count(&label, character.outfits.len(), MAX_OUTFITS)?;
    require_unique_ids("outfit", character.outfits.iter().map(|o| &o.id))?;
    character.outfits.iter().try_for_each(require_valid_outfit)
}

fn require_valid_outfit(outfit: &CharacterOutfit) -> ProjectResult<()> {
    let label = format!("versions on outfit {:?}", outfit.id);
    require_count(&label, outfit.versions.len(), MAX_VERSIONS)
}
