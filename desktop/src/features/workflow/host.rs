use crate::features::library::models::LibraryVoice;
use crate::features::pipeline::models::PipelineTarget;
use crate::features::pipeline::models::TaskRequest;
use crate::features::preproduction::lookbook::models::LookbookGenerateRequest;
use crate::features::preproduction::lookbook::models::LookbookImage;
use crate::features::production::storybook::models::StorybookFrameRequest;
use crate::features::production::storybook::models::StorybookFrameResult;
use crate::features::project::service::ProjectWorkspace;
use crate::features::settings::repository::SettingsRepository;
use crate::mcp::sources::Sources;
use crate::models::error::AppResult;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Arc;

pub struct PipelineRequest {
    pub kind: &'static str,
    pub project_id: i64,
    pub params: Value,
    pub tasks: Vec<TaskRequest>,
    pub sink: Arc<dyn PipelineTarget>,
}

pub trait WorkflowHost: Send + Sync {
    fn workspace_dir(&self) -> Option<PathBuf>;
    fn projects(&self) -> AppResult<ProjectWorkspace>;
    fn sources(&self) -> Result<Sources, String>;
    fn settings(&self) -> SettingsRepository;
    fn voices(&self) -> Result<Vec<LibraryVoice>, String>;
    fn start_pipeline(&self, request: PipelineRequest) -> Result<i64, String>;
    fn cancel_pipeline(&self, pipeline_id: i64);
    fn render_lookbook(&self, request: LookbookGenerateRequest) -> AppResult<LookbookImage>;
    fn render_frame(&self, request: StorybookFrameRequest) -> AppResult<StorybookFrameResult>;
    fn scripting_changed(&self, project_id: i64);
    fn lookbook_changed(&self, project_id: i64);
    fn storybook_changed(&self, project_id: i64);
}
