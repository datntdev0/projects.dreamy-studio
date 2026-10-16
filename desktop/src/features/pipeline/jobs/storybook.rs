pub mod beats;
pub mod frames;

use crate::features::pipeline::jobs::script::source::project_of;
use crate::features::pipeline::models::PipelineError;
use crate::features::pipeline::models::PipelineResult;
use crate::features::pipeline::models::TaskRequest;
use crate::features::preproduction::scripting::apply::stored_script;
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

pub fn require_units(
    sources: &Sources,
    project_id: i64,
    tasks: &[TaskRequest],
) -> PipelineResult<()> {
    let project = project_of(sources, project_id).map_err(PipelineError::invalid)?;
    let script =
        stored_script(sources.details.as_ref(), project.id).map_err(PipelineError::invalid)?;
    let missing = tasks
        .iter()
        .find(|task| !script.units.iter().any(|unit| unit.id == task.chapter_id));
    match missing {
        Some(task) => Err(PipelineError::not_found(format!(
            "unit {} does not exist in project {project_id}",
            task.chapter_id
        ))),
        None => Ok(()),
    }
}
