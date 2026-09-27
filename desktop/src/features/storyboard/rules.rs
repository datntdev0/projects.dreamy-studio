use crate::features::preproduction::scripting::files::require_safe_id;
use crate::features::storyboard::models::PromptState;
use crate::features::storyboard::models::SheetState;
use crate::features::storyboard::models::StoryboardScene;
use crate::models::error::AppError;
use crate::models::error::AppResult;

pub const GRID_SIZE: u32 = 3;
const PANELS_MAX: u32 = GRID_SIZE * GRID_SIZE;

pub fn settled(mut scene: StoryboardScene) -> StoryboardScene {
    if scene.prompt_state == PromptState::Composing {
        scene.prompt_state = if scene.prompt.trim().is_empty() {
            PromptState::Empty
        } else {
            PromptState::Ready
        };
    }
    if scene.sheet.state == SheetState::Rendering {
        scene.sheet.state = if has_sheet(&scene) {
            SheetState::Done
        } else {
            SheetState::None
        };
    }
    scene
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

pub fn require_panels(panels: u32) -> AppResult<()> {
    if (1..=PANELS_MAX).contains(&panels) {
        Ok(())
    } else {
        Err(AppError::invalid(format!(
            "a storyboard sheet has 1 to {PANELS_MAX} panels"
        )))
    }
}

pub fn require_prompt(prompt: &str) -> AppResult<()> {
    if prompt.trim().is_empty() {
        Err(AppError::invalid("storyboard prompt must not be empty"))
    } else {
        Ok(())
    }
}
