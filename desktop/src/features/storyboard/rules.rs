use crate::features::preproduction::scripting::files::require_safe_id;
use crate::features::storyboard::models::SheetState;
use crate::features::storyboard::models::StoryboardCharacter;
use crate::features::storyboard::models::StoryboardScene;
use crate::models::error::AppError;
use crate::models::error::AppResult;

pub const GRID_SIZE: u32 = 3;
pub const PANELS_MAX: u32 = GRID_SIZE * GRID_SIZE;

pub fn settled(mut scene: StoryboardScene) -> StoryboardScene {
    migrate_panels(&mut scene);
    if scene.sheet.state == SheetState::Rendering {
        scene.sheet.state = if has_sheet(&scene) {
            SheetState::Done
        } else {
            SheetState::None
        };
    }
    scene
}

fn migrate_panels(scene: &mut StoryboardScene) {
    let panels = std::mem::take(&mut scene.panels);
    if is_blank(&scene.description) {
        scene.description = panels
            .iter()
            .map(|panel| panel.trim())
            .filter(|panel| !panel.is_empty())
            .collect::<Vec<_>>()
            .join("\n");
    }
}

fn has_sheet(scene: &StoryboardScene) -> bool {
    scene
        .sheet
        .path
        .as_deref()
        .is_some_and(|path| !path.trim().is_empty())
}

pub fn require_scene_id(scene_id: &str) -> AppResult<()> {
    require_safe_id("scene", scene_id)
}

pub fn require_description(description: &str) -> AppResult<()> {
    if is_blank(description) {
        return Err(AppError::invalid(
            "storyboard scene description must not be empty",
        ));
    }
    Ok(())
}

pub fn require_characters(characters: &[StoryboardCharacter]) -> AppResult<()> {
    if characters.iter().any(|character| is_blank(&character.name)) {
        return Err(AppError::invalid(
            "storyboard character name must not be empty",
        ));
    }
    Ok(())
}

fn is_blank(text: &str) -> bool {
    text.trim().is_empty()
}
