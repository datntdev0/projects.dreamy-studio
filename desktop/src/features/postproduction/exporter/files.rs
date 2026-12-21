use crate::features::novel::files::write_atomic;
use crate::features::postproduction::exporter::models::EpisodesFile;
use crate::features::postproduction::exporter::models::ExporterFile;
use crate::features::postproduction::exporter::models::ExporterWaveform;
use crate::features::postproduction::exporter::models::MAIN_EPISODE;
use crate::features::postproduction::exporter::models::NarrationMeta;
use crate::features::postproduction::exporter::models::RenderJobFile;
use crate::features::postproduction::exporter::models::RendersFile;
use crate::features::preproduction::scripting::files::require_safe_id;
use crate::features::project::files::PROJECTS_DIR;
use crate::features::project::files::read_json;
use crate::features::project::files::write_json;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use crate::shared::files::read_if_exists;
use crate::shared::files::remove_dir_if_exists;
use crate::shared::files::remove_if_exists;
use std::fs;
use std::io;
use std::io::ErrorKind;
use std::path::Path;
use std::path::PathBuf;

const EXPORTER_DIR: &str = "exporter";
const LEGACY_DIR: &str = "encoder";
const TIMELINE_FILE: &str = "timeline.json";
const RENDERS_FILE: &str = "renders.json";
const EPISODES_FILE: &str = "episodes.json";
const EPISODES_DIR: &str = "episodes";
const CACHE_DIR: &str = "cache";
const MEDIA_DIR: &str = "media";
const NARRATION_DIR: &str = "narration";
const PEAKS_DIR: &str = "peaks";
const AUDIO_DIR: &str = "audio";
const WAVEFORM_DIR: &str = "waveform";
const SPECTRUM_DIR: &str = "spectrum";
const SPECTRUM_VERSION: &str = "v1";
const RENDER_DIR: &str = "render";
const JOBS_DIR: &str = "renders";
const OUTPUT_DIR: &str = "output";

pub fn rename_legacy_dirs(workspace_dir: &Path) -> io::Result<()> {
    let projects = match fs::read_dir(workspace_dir.join(PROJECTS_DIR)) {
        Ok(projects) => projects,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error),
    };
    for project in projects {
        rename_legacy_dir(&project?.path())?;
    }
    Ok(())
}

fn rename_legacy_dir(project_dir: &Path) -> io::Result<()> {
    let legacy = project_dir.join(LEGACY_DIR);
    let target = project_dir.join(EXPORTER_DIR);
    if !legacy.is_dir() || target.exists() {
        return Ok(());
    }
    fs::rename(&legacy, &target).map_err(|error| {
        io::Error::new(
            error.kind(),
            format!(
                "cannot rename {} to {EXPORTER_DIR}, close any program using it: {error}",
                legacy.display()
            ),
        )
    })
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NarrationPaths {
    pub wav: PathBuf,
    pub srt: PathBuf,
    pub meta: PathBuf,
}

impl NarrationPaths {
    pub fn partial_wav(&self) -> PathBuf {
        self.wav.with_extension("part")
    }

    pub fn scratch_wav(&self) -> PathBuf {
        self.wav.with_extension("mix.wav")
    }
}

#[derive(Debug, Clone)]
pub struct ExporterFiles {
    dir: PathBuf,
}

impl ExporterFiles {
    pub fn new(project_dir: &Path) -> Self {
        Self {
            dir: project_dir.join(EXPORTER_DIR),
        }
    }

    pub fn read_timeline(&self) -> AppResult<Option<ExporterFile>> {
        read_json(&self.dir.join(TIMELINE_FILE))
    }

    pub fn read_timeline_of(&self, episode: Option<&str>) -> AppResult<Option<ExporterFile>> {
        read_json(&self.timeline_path(episode)?)
    }

    pub fn write_timeline_of(&self, episode: Option<&str>, file: &ExporterFile) -> AppResult<()> {
        write_json(&self.timeline_path(episode)?, file)
    }

    pub fn require_timeline_of(&self, episode: Option<&str>) -> AppResult<()> {
        self.timeline_path(episode).map(|_| ())
    }

    pub fn read_episodes(&self) -> AppResult<EpisodesFile> {
        Ok(read_json(&self.dir.join(EPISODES_FILE))?.unwrap_or_default())
    }

    pub fn write_episodes(&self, file: &EpisodesFile) -> AppResult<()> {
        write_json(&self.dir.join(EPISODES_FILE), file)
    }

    pub fn read_episode_timeline(&self, episode_id: &str) -> AppResult<Option<ExporterFile>> {
        read_json(&self.episode_path(episode_id)?)
    }

    pub fn has_episode_timeline(&self, episode_id: &str) -> bool {
        self.episode_path(episode_id)
            .is_ok_and(|path| path.is_file())
    }

    pub fn remove_episode_timeline(&self, episode_id: &str) -> AppResult<()> {
        remove_if_exists(&self.episode_path(episode_id)?)?;
        Ok(())
    }

    pub fn remove_episode_timelines(&self) -> AppResult<()> {
        remove_dir_if_exists(&self.dir.join(EPISODES_DIR))?;
        Ok(())
    }

    fn timeline_path(&self, episode: Option<&str>) -> AppResult<PathBuf> {
        match episode.filter(|id| *id != MAIN_EPISODE) {
            Some(id) => {
                self.require_episode(id)?;
                self.episode_path(id)
            }
            None => Ok(self.dir.join(TIMELINE_FILE)),
        }
    }

    fn require_episode(&self, episode_id: &str) -> AppResult<()> {
        let known = self
            .read_episodes()?
            .episodes
            .iter()
            .any(|episode| episode.id == episode_id);
        if known {
            Ok(())
        } else {
            Err(AppError::not_found(format!(
                "episode {episode_id} does not exist"
            )))
        }
    }

    fn episode_path(&self, episode_id: &str) -> AppResult<PathBuf> {
        require_safe_id("episode", episode_id)?;
        Ok(self
            .dir
            .join(EPISODES_DIR)
            .join(format!("{episode_id}.json")))
    }

    pub fn read_renders(&self) -> AppResult<RendersFile> {
        Ok(read_json(&self.dir.join(RENDERS_FILE))?.unwrap_or_default())
    }

    pub fn write_renders(&self, file: &RendersFile) -> AppResult<()> {
        write_json(&self.dir.join(RENDERS_FILE), file)
    }

    pub fn media_dir(&self) -> PathBuf {
        self.dir.join(MEDIA_DIR)
    }

    pub fn output_dir(&self) -> PathBuf {
        self.dir.join(OUTPUT_DIR)
    }

    pub fn delete_output(&self) -> AppResult<()> {
        remove_dir_if_exists(&self.output_dir())?;
        Ok(())
    }

    pub fn scratch_dir(&self, render_id: i64) -> PathBuf {
        self.dir
            .join(CACHE_DIR)
            .join(RENDER_DIR)
            .join(render_id.to_string())
    }

    pub fn read_render_job(&self, render_id: i64) -> AppResult<Option<RenderJobFile>> {
        read_json(&self.job_path(render_id))
    }

    pub fn write_render_job(&self, render_id: i64, job: &RenderJobFile) -> AppResult<()> {
        write_json(&self.job_path(render_id), job)
    }

    fn job_path(&self, render_id: i64) -> PathBuf {
        self.dir.join(JOBS_DIR).join(format!("{render_id}.json"))
    }

    pub fn narration_paths(
        &self,
        source_project_id: i64,
        unit_id: &str,
    ) -> AppResult<NarrationPaths> {
        require_safe_id("unit", unit_id)?;
        let base = self
            .dir
            .join(CACHE_DIR)
            .join(NARRATION_DIR)
            .join(format!("{source_project_id}-{unit_id}"));
        Ok(NarrationPaths {
            wav: base.with_extension("wav"),
            srt: base.with_extension("srt"),
            meta: base.with_extension("json"),
        })
    }

    pub fn read_narration_meta(&self, paths: &NarrationPaths) -> Option<NarrationMeta> {
        read_json(&paths.meta).ok().flatten()
    }

    pub fn write_narration_meta(
        &self,
        paths: &NarrationPaths,
        meta: &NarrationMeta,
    ) -> AppResult<()> {
        write_json(&paths.meta, meta)
    }

    pub fn write_narration_subtitles(&self, paths: &NarrationPaths, text: &str) -> AppResult<()> {
        if let Some(parent) = paths.srt.parent() {
            fs::create_dir_all(parent)?;
        }
        write_atomic(&paths.srt, text.as_bytes())?;
        Ok(())
    }

    pub fn read_audio_flag(&self, key: &str) -> Option<bool> {
        read_json(&self.audio_flag_path(key)).ok().flatten()
    }

    pub fn write_audio_flag(&self, key: &str, has_audio: bool) -> AppResult<()> {
        write_json(&self.audio_flag_path(key), &has_audio)
    }

    pub fn read_peaks(&self, key: &str) -> Option<Vec<f32>> {
        read_json(&self.peaks_path(key)).ok().flatten()
    }

    pub fn write_peaks(&self, key: &str, peaks: &[f32]) -> AppResult<()> {
        write_json(&self.peaks_path(key), &peaks)
    }

    pub fn read_waveform(&self, key: &str) -> Option<ExporterWaveform> {
        read_json(&self.waveform_path(key)).ok().flatten()
    }

    pub fn write_waveform(&self, key: &str, waveform: &ExporterWaveform) -> AppResult<()> {
        write_json(&self.waveform_path(key), waveform)
    }

    pub fn read_spectrum(&self, key: &str) -> Option<Vec<u8>> {
        read_if_exists(&self.spectrum_path(key)).ok().flatten()
    }

    pub fn write_spectrum(&self, key: &str, levels: &[u8]) -> AppResult<()> {
        let path = self.spectrum_path(key);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        write_atomic(&path, levels)?;
        Ok(())
    }

    fn spectrum_path(&self, key: &str) -> PathBuf {
        self.dir
            .join(CACHE_DIR)
            .join(SPECTRUM_DIR)
            .join(format!("{key}-{SPECTRUM_VERSION}.bin"))
    }

    fn waveform_path(&self, key: &str) -> PathBuf {
        self.dir
            .join(CACHE_DIR)
            .join(WAVEFORM_DIR)
            .join(format!("{key}.json"))
    }

    fn audio_flag_path(&self, key: &str) -> PathBuf {
        self.dir
            .join(CACHE_DIR)
            .join(AUDIO_DIR)
            .join(format!("{key}.json"))
    }

    fn peaks_path(&self, key: &str) -> PathBuf {
        self.dir
            .join(CACHE_DIR)
            .join(PEAKS_DIR)
            .join(format!("{key}.json"))
    }
}
