use crate::features::postproduction::exporter::files::ExporterFiles;
use crate::features::postproduction::exporter::models::EXPORTER_MODULE;
use crate::features::postproduction::exporter::models::ExporterRenderStatus;
use crate::features::project::models::ProjectModuleState;
use crate::models::error::AppResult;

pub fn exporter_progress(files: &ExporterFiles) -> AppResult<ProjectModuleState> {
    if files.read_timeline()?.is_none() {
        return Ok(ProjectModuleState::idle(EXPORTER_MODULE, 1));
    }
    let exports = files
        .read_renders()?
        .renders
        .iter()
        .filter(|render| render.status == ExporterRenderStatus::Done)
        .count();
    let done = usize::from(exports > 0);
    Ok(ProjectModuleState {
        id: EXPORTER_MODULE.to_string(),
        state: if done == 1 { "done" } else { "doing" }.to_string(),
        done,
        total: 1,
        note: format!("1 timeline · {exports} exports"),
    })
}
