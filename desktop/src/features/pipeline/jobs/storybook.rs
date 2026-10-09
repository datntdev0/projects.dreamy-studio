pub mod beats;
pub mod frames;

use crate::features::production::storybook::models::StorybookFrameRequest;
use crate::features::production::storybook::models::StorybookFrameResult;
use crate::features::project::service::ProjectWorkspace;
use crate::features::settings::repository::SettingsRepository;
use crate::mcp::sources::Sources;
use crate::models::error::AppResult;

pub trait StorybookHost: Send + Sync {
    fn projects(&self) -> AppResult<ProjectWorkspace>;
    fn sources(&self) -> Result<Sources, String>;
    fn settings(&self) -> SettingsRepository;
    fn render_frame(&self, request: StorybookFrameRequest) -> AppResult<StorybookFrameResult>;
    fn storybook_changed(&self, project_id: i64);
}
