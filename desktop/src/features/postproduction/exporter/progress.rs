use crate::features::postproduction::exporter::episodes::has_any_timeline;
use crate::features::postproduction::exporter::files::ExporterFiles;
use crate::features::postproduction::exporter::models::EXPORTER_MODULE;
use crate::features::postproduction::exporter::models::EpisodesFile;
use crate::features::postproduction::exporter::models::ExporterEpisodeMode;
use crate::features::postproduction::exporter::models::ExporterRenderStatus;
use crate::features::project::models::ProjectModuleState;
use crate::models::error::AppResult;

pub fn exporter_progress(files: &ExporterFiles) -> AppResult<ProjectModuleState> {
    let episodes = files.read_episodes()?;
    if !has_any_timeline(files, &episodes)? {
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
        note: progress_note(&episodes, exports),
    })
}

fn progress_note(episodes: &EpisodesFile, exports: usize) -> String {
    if episodes.plan.mode == ExporterEpisodeMode::Single {
        format!("1 timeline · {exports} exports")
    } else {
        format!("{} episodes · {exports} exports", episodes.episodes.len())
    }
}
