use crate::features::novel::files::write_atomic;
use crate::features::postproduction::videoeditor::models::EncoderFile;
use crate::features::postproduction::videoeditor::models::EncoderWaveform;
use crate::features::postproduction::videoeditor::models::NarrationMeta;
use crate::features::postproduction::videoeditor::models::RenderJobFile;
use crate::features::postproduction::videoeditor::models::RendersFile;
use crate::features::preproduction::scripting::files::require_safe_id;
use crate::features::project::files::read_json;
use crate::features::project::files::write_json;
use crate::models::error::AppResult;
use std::fs;
use std::path::Path;
use std::path::PathBuf;

const ENCODER_DIR: &str = "encoder";
const TIMELINE_FILE: &str = "timeline.json";
const RENDERS_FILE: &str = "renders.json";
const CACHE_DIR: &str = "cache";
const MEDIA_DIR: &str = "media";
const NARRATION_DIR: &str = "narration";
const PEAKS_DIR: &str = "peaks";
const WAVEFORM_DIR: &str = "waveform";
const RENDER_DIR: &str = "render";
const JOBS_DIR: &str = "renders";
const EXPORTS_DIR: &str = "exports";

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
pub struct EncoderFiles {
    project_dir: PathBuf,
    dir: PathBuf,
}

impl EncoderFiles {
    pub fn new(project_dir: &Path) -> Self {
        Self {
            project_dir: project_dir.to_path_buf(),
            dir: project_dir.join(ENCODER_DIR),
        }
    }

    pub fn read_timeline(&self) -> AppResult<Option<EncoderFile>> {
        read_json(&self.dir.join(TIMELINE_FILE))
    }

    pub fn write_timeline(&self, file: &EncoderFile) -> AppResult<()> {
        write_json(&self.dir.join(TIMELINE_FILE), file)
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

    pub fn exports_dir(&self) -> PathBuf {
        self.project_dir.join(EXPORTS_DIR)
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

    pub fn read_peaks(&self, key: &str) -> Option<Vec<f32>> {
        read_json(&self.peaks_path(key)).ok().flatten()
    }

    pub fn write_peaks(&self, key: &str, peaks: &[f32]) -> AppResult<()> {
        write_json(&self.peaks_path(key), &peaks)
    }

    pub fn read_waveform(&self, key: &str) -> Option<EncoderWaveform> {
        read_json(&self.waveform_path(key)).ok().flatten()
    }

    pub fn write_waveform(&self, key: &str, waveform: &EncoderWaveform) -> AppResult<()> {
        write_json(&self.waveform_path(key), waveform)
    }

    fn waveform_path(&self, key: &str) -> PathBuf {
        self.dir
            .join(CACHE_DIR)
            .join(WAVEFORM_DIR)
            .join(format!("{key}.json"))
    }

    fn peaks_path(&self, key: &str) -> PathBuf {
        self.dir
            .join(CACHE_DIR)
            .join(PEAKS_DIR)
            .join(format!("{key}.json"))
    }
}
