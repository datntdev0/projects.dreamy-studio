pub mod apply;
pub mod batch;
pub mod description;
pub mod random;
pub mod rewrite;
pub mod verify;
pub mod vision;
pub mod visual;

use crate::features::pipeline::jobs::lookbook::batch::REF_PREFIX;
use crate::features::pipeline::models::PipelineIssue;
use crate::features::preproduction::lookbook::models::LookbookGenerateRequest;
use crate::features::preproduction::lookbook::models::LookbookImage;
use crate::features::project::service::ProjectWorkspace;
use crate::features::settings::repository::SettingsRepository;
use crate::mcp::sources::Sources;
use crate::models::error::AppResult;

pub const VARIANT_SEPARATOR: char = '/';

pub trait LookbookHost: Send + Sync {
    fn projects(&self) -> AppResult<ProjectWorkspace>;
    fn sources(&self) -> Result<Sources, String>;
    fn settings(&self) -> SettingsRepository;
    fn render_lookbook(&self, request: LookbookGenerateRequest) -> AppResult<LookbookImage>;
    fn lookbook_changed(&self, project_id: i64);
}

pub fn entry_target(issue: &PipelineIssue) -> Option<&str> {
    let target = issue.target.as_deref()?.strip_prefix(REF_PREFIX)?;
    target.split(VARIANT_SEPARATOR).next()
}

pub fn variant_target(entry_id: &str, variant_id: &str) -> String {
    format!("{REF_PREFIX}{entry_id}{VARIANT_SEPARATOR}{variant_id}")
}
