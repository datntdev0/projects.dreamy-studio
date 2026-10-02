use crate::features::postproduction::videoeditor::files::EncoderFiles;
use crate::features::postproduction::videoeditor::models::ENCODER_MODULE;
use crate::features::postproduction::videoeditor::models::EncoderRenderStatus;
use crate::features::project::models::ProjectModuleState;
use crate::models::error::AppResult;

pub fn encoder_progress(files: &EncoderFiles) -> AppResult<ProjectModuleState> {
    if files.read_timeline()?.is_none() {
        return Ok(ProjectModuleState::idle(ENCODER_MODULE, 1));
    }
    let exports = files
        .read_renders()?
        .renders
        .iter()
        .filter(|render| render.status == EncoderRenderStatus::Done)
        .count();
    let done = usize::from(exports > 0);
    Ok(ProjectModuleState {
        id: ENCODER_MODULE.to_string(),
        state: if done == 1 { "done" } else { "doing" }.to_string(),
        done,
        total: 1,
        note: format!("1 timeline · {exports} exports"),
    })
}
