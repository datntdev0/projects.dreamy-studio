use crate::features::library::sounds;
use crate::features::novel::files::write_atomic;
use crate::features::postproduction::exporter::acceleration::resolve_backend;
use crate::features::postproduction::exporter::acceleration::used_encoder;
use crate::features::postproduction::exporter::assemble::AssembleInput;
use crate::features::postproduction::exporter::assemble::assemble_file;
use crate::features::postproduction::exporter::captions::media_cues;
use crate::features::postproduction::exporter::captions::timeline_cues;
use crate::features::postproduction::exporter::catalog::CatalogInput;
use crate::features::postproduction::exporter::catalog::CatalogItem;
use crate::features::postproduction::exporter::catalog::LIBRARY_SOUND_PREFIX;
use crate::features::postproduction::exporter::catalog::NarrationSource;
use crate::features::postproduction::exporter::catalog::apply_prepared;
use crate::features::postproduction::exporter::catalog::build_catalog;
use crate::features::postproduction::exporter::catalog::import_item;
use crate::features::postproduction::exporter::catalog::prepared_meta;
use crate::features::postproduction::exporter::catalog::project_units;
use crate::features::postproduction::exporter::exports::export_stem;
use crate::features::postproduction::exporter::exports::render_summary;
use crate::features::postproduction::exporter::exports::require_valid_settings;
use crate::features::postproduction::exporter::exports::reserve_export;
use crate::features::postproduction::exporter::exports::write_export_sidecar;
use crate::features::postproduction::exporter::files::EncoderFiles;
use crate::features::postproduction::exporter::imports::import_images;
use crate::features::postproduction::exporter::mixdown::MixdownRequest;
use crate::features::postproduction::exporter::mixdown::build_mixdown;
use crate::features::postproduction::exporter::models::ENCODER_SCHEMA;
use crate::features::postproduction::exporter::models::EncoderAssembleRequest;
use crate::features::postproduction::exporter::models::EncoderClip;
use crate::features::postproduction::exporter::models::EncoderExportSettings;
use crate::features::postproduction::exporter::models::EncoderFile;
use crate::features::postproduction::exporter::models::EncoderHardware;
use crate::features::postproduction::exporter::models::EncoderMedia;
use crate::features::postproduction::exporter::models::EncoderMediaKind;
use crate::features::postproduction::exporter::models::EncoderMediaSource;
use crate::features::postproduction::exporter::models::EncoderRender;
use crate::features::postproduction::exporter::models::EncoderRenderStatus;
use crate::features::postproduction::exporter::models::EncoderTimeline;
use crate::features::postproduction::exporter::models::EncoderUnit;
use crate::features::postproduction::exporter::models::EncoderWaveform;
use crate::features::postproduction::exporter::models::RenderJobFile;
use crate::features::postproduction::exporter::models::RendersFile;
use crate::features::postproduction::exporter::peaks;
use crate::features::postproduction::exporter::premiere::PREMIERE_EXTENSION;
use crate::features::postproduction::exporter::premiere::PREMIERE_PRESET;
use crate::features::postproduction::exporter::premiere::PremiereInput;
use crate::features::postproduction::exporter::premiere::premiere_summary;
use crate::features::postproduction::exporter::premiere::premiere_xml;
use crate::features::postproduction::exporter::rules::missing_media;
use crate::features::postproduction::exporter::rules::normalize_transform;
use crate::features::postproduction::exporter::rules::require_valid_timeline;
use crate::features::postproduction::exporter::storyboard::StoryShot;
use crate::features::postproduction::exporter::storyboard::expand_reels;
use crate::features::postproduction::exporter::storyboard::story_reels;
use crate::features::postproduction::exporter::timeline::render_range;
use crate::features::postproduction::exporter::waveform;
use crate::features::project::service::ProjectWorkspace;
use crate::features::workspace::inspector::WORKSPACE_DB_FILE;
use crate::features::workspace::repository::format_timestamp;
use crate::infra::storage::database::Database;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use chrono::Utc;
use std::collections::HashMap;
use std::collections::HashSet;
use std::path::Path;
use std::path::PathBuf;
use std::sync::Mutex;

static MIXDOWN_GATE: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone)]
pub struct ResolvedMedia {
    pub media: EncoderMedia,
    pub file: Option<PathBuf>,
    pub subtitles: Option<PathBuf>,
    pub shots: Vec<StoryShot>,
}

#[derive(Debug, Clone)]
pub struct EncoderWorkspace {
    projects: ProjectWorkspace,
}

impl EncoderWorkspace {
    pub fn new(projects: ProjectWorkspace) -> Self {
        Self { projects }
    }

    pub fn dir(&self) -> &Path {
        self.projects.dir()
    }

    pub fn files(&self, project_id: i64) -> AppResult<EncoderFiles> {
        self.projects
            .with_project(project_id, |_, dir| Ok(EncoderFiles::new(dir)))
    }

    pub fn get(&self, project_id: i64) -> AppResult<Option<EncoderTimeline>> {
        let input = self.input(project_id)?;
        let Some(file) = EncoderFiles::new(&input.current_dir()).read_timeline()? else {
            return Ok(None);
        };
        Ok(Some(with_catalog(&input, file)?))
    }

    pub fn save(&self, project_id: i64, mut timeline: EncoderTimeline) -> AppResult<()> {
        require_valid_timeline(&timeline)?;
        timeline.clips.iter_mut().for_each(normalize_transform);
        let updated_at = if timeline.updated_at.is_empty() {
            now_text()
        } else {
            timeline.updated_at
        };
        let file = EncoderFile {
            schema: ENCODER_SCHEMA,
            sequence: timeline.sequence,
            tracks: timeline.tracks,
            clips: timeline.clips,
            updated_at,
        };
        self.projects.with_project(project_id, |_, dir| {
            EncoderFiles::new(dir).write_timeline(&file)
        })
    }

    pub fn units(&self, project_id: i64) -> AppResult<Vec<EncoderUnit>> {
        let input = self.input(project_id)?;
        let dir = input.current_dir();
        let mut units = project_units(&input.workspace_dir, &input.current, &dir)?;
        units.sort_by_key(|unit| unit.no);
        let reels = story_reels(&dir, &units)?;
        Ok(units
            .into_iter()
            .map(|unit| EncoderUnit {
                frames: reels
                    .iter()
                    .find(|reel| reel.unit.id == unit.id)
                    .map_or(0, |reel| reel.shots.len()),
                id: unit.id,
                no: unit.no,
                title: unit.title,
            })
            .collect())
    }

    pub fn media(&self, project_id: i64) -> AppResult<Vec<EncoderMedia>> {
        let input = self.input(project_id)?;
        Ok(build_catalog(&input)?
            .into_iter()
            .map(|item| item.media)
            .collect())
    }

    pub fn media_import(&self, project_id: i64, paths: &[String]) -> AppResult<Vec<EncoderMedia>> {
        let input = self.input(project_id)?;
        let files = EncoderFiles::new(&input.current_dir());
        let copies = import_images(&files.media_dir(), paths)?;
        Ok(copies
            .iter()
            .filter_map(|path| import_item(path))
            .map(|item| item.media)
            .collect())
    }

    pub fn media_prepare(&self, project_id: i64, media_id: &str) -> AppResult<EncoderMedia> {
        let input = self.input(project_id)?;
        let files = EncoderFiles::new(&input.current_dir());
        let mut item = find_item(build_catalog(&input)?, media_id)?;
        ensure_narration(&files, &mut item)?;
        fill_peaks(&input, &files, &mut item);
        Ok(item.media)
    }

    pub fn media_waveform(&self, project_id: i64, media_id: &str) -> AppResult<EncoderWaveform> {
        let input = self.input(project_id)?;
        let files = EncoderFiles::new(&input.current_dir());
        let mut item = find_item(build_catalog(&input)?, media_id)?;
        if !has_timed_audio(&item.media) {
            return Ok(EncoderWaveform::empty(waveform::WAVEFORM_RATE));
        }
        ensure_narration(&files, &mut item)?;
        Ok(waveform::resolve(&files, item.file.as_deref()))
    }

    pub fn resolve_media(
        &self,
        project_id: i64,
        media_ids: &[String],
    ) -> AppResult<HashMap<String, ResolvedMedia>> {
        let input = self.input(project_id)?;
        let files = EncoderFiles::new(&input.current_dir());
        let wanted: HashSet<&str> = media_ids.iter().map(String::as_str).collect();
        let mut resolved = HashMap::new();
        for mut item in build_catalog(&input)? {
            if wanted.contains(item.media.id.as_str()) {
                ensure_narration(&files, &mut item)?;
                resolved.insert(item.media.id.clone(), resolved_of(item));
            }
        }
        Ok(resolved)
    }

    pub fn assemble(
        &self,
        project_id: i64,
        request: &EncoderAssembleRequest,
    ) -> AppResult<EncoderTimeline> {
        let input = self.input(project_id)?;
        let dir = input.current_dir();
        let units = project_units(&input.workspace_dir, &input.current, &dir)?;
        let unit = units
            .iter()
            .find(|unit| unit.id == request.unit_id)
            .ok_or_else(|| {
                AppError::not_found(format!("unit {} does not exist", request.unit_id))
            })?;
        let reel = story_reels(&dir, std::slice::from_ref(unit))?.pop();
        let files = EncoderFiles::new(&dir);
        let narration = self.narration_for_assemble(&input, &files, request)?;
        if reel.is_none() && narration.is_none() {
            return Err(AppError::invalid(format!(
                "unit {} has neither storybook images nor narration",
                unit.id
            )));
        }
        let story = reel.map(|reel| (reel.media_id(), reel.total_ms));
        let file = assemble_file(&AssembleInput {
            unit_title: &unit.title,
            story: story
                .as_ref()
                .map(|(id, duration)| (id.as_str(), *duration)),
            narration: narration
                .as_ref()
                .map(|(id, duration)| (id.as_str(), *duration)),
            updated_at: now_text(),
        });
        self.persist(project_id, &input, file)
    }

    pub fn list_renders(&self, project_id: i64) -> AppResult<Vec<EncoderRender>> {
        let input = self.input(project_id)?;
        let mut renders = EncoderFiles::new(&input.current_dir())
            .read_renders()?
            .renders;
        renders.sort_by_key(|render| std::cmp::Reverse(render.id));
        Ok(renders)
    }

    pub fn render(&self, project_id: i64, render_id: i64) -> AppResult<EncoderRender> {
        self.list_renders(project_id)?
            .into_iter()
            .find(|render| render.id == render_id)
            .ok_or_else(|| AppError::not_found(format!("render {render_id} does not exist")))
    }

    pub fn update_renders<T>(
        &self,
        project_id: i64,
        change: impl FnOnce(&mut RendersFile) -> T,
    ) -> AppResult<T> {
        self.projects.with_project(project_id, |_, dir| {
            let files = EncoderFiles::new(dir);
            let mut file = files.read_renders()?;
            let outcome = change(&mut file);
            files.write_renders(&file)?;
            Ok(outcome)
        })
    }

    pub fn create_render(
        &self,
        project_id: i64,
        settings: EncoderExportSettings,
        hardware: &[EncoderHardware],
    ) -> AppResult<EncoderRender> {
        require_valid_settings(&settings)?;
        let backend = resolve_backend(&settings, hardware)?;
        let stem = export_stem(&settings.file_name)?;
        let timeline = self.saved_timeline(project_id)?;
        let duration_ms = render_range(&settings, &timeline.clips).duration_ms();
        if duration_ms <= 0 {
            return Err(AppError::invalid("there is nothing to render"));
        }
        let record = EncoderRender {
            file_name: stem,
            preset_id: settings.preset_id.clone(),
            summary: render_summary(&settings, backend),
            video_encoder: used_encoder(&settings, backend),
            status: EncoderRenderStatus::Queued,
            duration_ms,
            created_at: now_text(),
            ..EncoderRender::default()
        };
        let created = self.update_renders(project_id, |file| push_record(file, record))?;
        let job = RenderJobFile { settings, timeline };
        let saved = self.projects.with_project(project_id, |_, dir| {
            EncoderFiles::new(dir).write_render_job(created.id, &job)
        });
        match saved {
            Ok(()) => Ok(created),
            Err(error) => {
                self.fail_render(project_id, created.id, &error.detail)?;
                Err(error)
            }
        }
    }

    pub fn export_premiere(
        &self,
        project_id: i64,
        settings: &EncoderExportSettings,
    ) -> AppResult<EncoderRender> {
        let timeline = self.saved_timeline(project_id)?;
        let range = render_range(settings, &timeline.clips);
        if range.duration_ms() <= 0 {
            return Err(AppError::invalid("there is nothing to export"));
        }
        let ids: Vec<String> = timeline
            .clips
            .iter()
            .map(|clip| clip.media_id.clone())
            .collect::<HashSet<String>>()
            .into_iter()
            .collect();
        let expanded = expand_reels(&timeline.clips, &self.resolve_media(project_id, &ids)?);
        let (clips, media) = (&expanded.clips, &expanded.media);
        let files = self.files(project_id)?;
        let output = reserve_export(
            &files.exports_dir(),
            &settings.file_name,
            PREMIERE_EXTENSION,
        )?;
        let xml = premiere_xml(&PremiereInput {
            name: &output.stem,
            sequence: &timeline.sequence,
            tracks: &timeline.tracks,
            clips,
            media,
            range,
        });
        write_atomic(&output.path, xml.as_bytes())?;
        let cues = timeline_cues(&timeline.tracks, clips, &media_cues(media), &range);
        let subtitles = write_export_sidecar(&output, settings, &cues)?;
        let record = EncoderRender {
            file_name: output.stem.clone(),
            preset_id: PREMIERE_PRESET.to_string(),
            summary: premiere_summary(&timeline.sequence),
            status: EncoderRenderStatus::Done,
            progress: 1.0,
            size_bytes: xml.len() as u64,
            duration_ms: range.duration_ms(),
            created_at: now_text(),
            path: Some(output.path.to_string_lossy().into_owned()),
            subtitle_path: subtitles.map(|path| path.to_string_lossy().into_owned()),
            ..EncoderRender::default()
        };
        self.update_renders(project_id, |file| push_record(file, record))
    }

    fn saved_timeline(&self, project_id: i64) -> AppResult<EncoderFile> {
        let file = self
            .projects
            .with_project(project_id, |_, dir| EncoderFiles::new(dir).read_timeline())?;
        file.ok_or_else(|| AppError::invalid("the timeline is empty"))
    }

    pub fn render_job(&self, project_id: i64, render_id: i64) -> AppResult<RenderJobFile> {
        let job = self.projects.with_project(project_id, |_, dir| {
            EncoderFiles::new(dir).read_render_job(render_id)
        })?;
        job.ok_or_else(|| AppError::not_found(format!("render {render_id} has no job file")))
    }

    pub fn update_render<T>(
        &self,
        project_id: i64,
        render_id: i64,
        change: impl FnOnce(&mut EncoderRender) -> T,
    ) -> AppResult<T> {
        let outcome = self.update_renders(project_id, |file| {
            file.renders
                .iter_mut()
                .find(|render| render.id == render_id)
                .map(change)
        })?;
        outcome.ok_or_else(|| AppError::not_found(format!("render {render_id} does not exist")))
    }

    pub fn fail_render(&self, project_id: i64, render_id: i64, detail: &str) -> AppResult<()> {
        self.update_render(project_id, render_id, |render| {
            render.status = EncoderRenderStatus::Failed;
            render.error = Some(detail.to_string());
        })
    }

    pub fn attach_pipeline(
        &self,
        project_id: i64,
        render_id: i64,
        pipeline_id: i64,
    ) -> AppResult<EncoderRender> {
        self.update_render(project_id, render_id, |render| {
            render.pipeline_id = Some(pipeline_id);
            render.clone()
        })
    }

    pub fn reconcile_renders(
        &self,
        project_id: i64,
        is_running: impl Fn(i64) -> bool,
    ) -> AppResult<()> {
        let needs_update = self
            .list_renders(project_id)?
            .iter()
            .any(|render| is_orphan(render, &is_running));
        if !needs_update {
            return Ok(());
        }
        self.update_renders(project_id, |file| {
            for render in &mut file.renders {
                if is_orphan(render, &is_running) {
                    render.status = EncoderRenderStatus::Failed;
                    render.error = Some(INTERRUPTED.to_string());
                }
            }
        })
    }

    pub fn cancel_target(&self, project_id: i64, render_id: i64) -> AppResult<Option<i64>> {
        self.update_render(project_id, render_id, |render| {
            let waiting = render.status == EncoderRenderStatus::Queued;
            if waiting {
                render.status = EncoderRenderStatus::Cancelled;
            }
            render.pipeline_id
        })
    }

    pub fn render_output(&self, project_id: i64, render_id: i64) -> AppResult<PathBuf> {
        let renders = self.list_renders(project_id)?;
        let path = renders
            .iter()
            .find(|render| render.id == render_id)
            .and_then(|render| render.path.as_deref())
            .map(PathBuf::from)
            .filter(|path| path.exists());
        path.ok_or_else(|| AppError::not_found(format!("render {render_id} has no output file")))
    }

    fn narration_for_assemble(
        &self,
        input: &CatalogInput,
        files: &EncoderFiles,
        request: &EncoderAssembleRequest,
    ) -> AppResult<Option<(String, i64)>> {
        let Some(media_id) = request.narration_media_id.as_deref() else {
            return Ok(None);
        };
        let mut item = find_item(build_catalog(input)?, media_id)?;
        if item.narration.is_none() {
            return Err(AppError::invalid(format!(
                "media {media_id} is not a narration"
            )));
        }
        let _ = ensure_narration(files, &mut item);
        Ok(Some((item.media.id, item.media.duration_ms)))
    }

    fn persist(
        &self,
        project_id: i64,
        input: &CatalogInput,
        file: EncoderFile,
    ) -> AppResult<EncoderTimeline> {
        let timeline = with_catalog(input, file.clone())?;
        require_valid_timeline(&timeline)?;
        self.projects.with_project(project_id, |_, dir| {
            EncoderFiles::new(dir).write_timeline(&file)
        })?;
        Ok(timeline)
    }

    fn input(&self, project_id: i64) -> AppResult<CatalogInput> {
        let current = self
            .projects
            .list()?
            .into_iter()
            .find(|project| project.id == project_id)
            .ok_or_else(|| AppError::not_found(format!("project {project_id} does not exist")))?;
        Ok(CatalogInput {
            workspace_dir: self.projects.dir().to_path_buf(),
            current,
        })
    }
}

const INTERRUPTED: &str = "interrupted";

fn is_orphan(render: &EncoderRender, is_running: &impl Fn(i64) -> bool) -> bool {
    let detached = render.pipeline_id.is_some_and(|id| !is_running(id));
    render.status.is_active() && detached
}

fn push_record(file: &mut RendersFile, mut record: EncoderRender) -> EncoderRender {
    record.id = file
        .renders
        .iter()
        .map(|render| render.id)
        .max()
        .unwrap_or(0)
        + 1;
    file.renders.push(record.clone());
    record
}

fn now_text() -> String {
    format_timestamp(Utc::now())
}

fn resolved_of(item: CatalogItem) -> ResolvedMedia {
    ResolvedMedia {
        media: item.media,
        file: item.file,
        subtitles: item.subtitles,
        shots: item.shots,
    }
}

fn find_item(items: Vec<CatalogItem>, media_id: &str) -> AppResult<CatalogItem> {
    items
        .into_iter()
        .find(|item| item.media.id == media_id)
        .ok_or_else(|| AppError::not_found(format!("media {media_id} does not exist")))
}

fn with_catalog(input: &CatalogInput, file: EncoderFile) -> AppResult<EncoderTimeline> {
    let mut media: Vec<EncoderMedia> = build_catalog(input)?
        .into_iter()
        .map(|item| item.media)
        .collect();
    attach_missing(&mut media, &file.clips);
    Ok(EncoderTimeline {
        sequence: file.sequence,
        media,
        tracks: file.tracks,
        clips: file.clips,
        updated_at: file.updated_at,
    })
}

fn attach_missing(media: &mut Vec<EncoderMedia>, clips: &[EncoderClip]) {
    let mut known: HashSet<String> = media.iter().map(|entry| entry.id.clone()).collect();
    for clip in clips {
        if known.insert(clip.media_id.clone()) {
            media.push(missing_media(&clip.media_id));
        }
    }
}

fn ensure_narration(files: &EncoderFiles, item: &mut CatalogItem) -> AppResult<()> {
    let Some(narration) = item.narration.take() else {
        return Ok(());
    };
    let built = build_when_stale(files, &narration);
    apply_prepared(files, item, &narration);
    item.narration = Some(narration);
    built
}

fn build_when_stale(files: &EncoderFiles, narration: &NarrationSource) -> AppResult<()> {
    let _gate = MIXDOWN_GATE
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if prepared_meta(files, narration).is_some() {
        return Ok(());
    }
    let request = MixdownRequest {
        audiobook: &narration.audiobook,
        unit_id: &narration.unit_id,
        plan: &narration.plan,
        records: &narration.records,
        signature: &narration.signature,
        paths: &narration.paths,
    };
    build_mixdown(files, &request).map(|_| ())
}

fn has_timed_audio(media: &EncoderMedia) -> bool {
    matches!(
        media.kind,
        EncoderMediaKind::Audio | EncoderMediaKind::Video
    )
}

fn fill_peaks(input: &CatalogInput, files: &EncoderFiles, item: &mut CatalogItem) {
    if !has_timed_audio(&item.media) || item.media.peaks.is_some() {
        return;
    }
    item.media.peaks = library_peaks(input, &item.media).or_else(|| decoded_peaks(files, item));
}

fn library_peaks(input: &CatalogInput, media: &EncoderMedia) -> Option<Vec<f32>> {
    if media.source != EncoderMediaSource::Library {
        return None;
    }
    let id: i64 = media.id.strip_prefix(LIBRARY_SOUND_PREFIX)?.parse().ok()?;
    let db = Database::open_read_only(&input.workspace_dir.join(WORKSPACE_DB_FILE)).ok()?;
    let levels = sounds::peaks(db.connection(), id).ok()?;
    (!levels.is_empty()).then(|| peaks::from_levels(&levels))
}

fn decoded_peaks(files: &EncoderFiles, item: &CatalogItem) -> Option<Vec<f32>> {
    let file = item.file.as_deref()?;
    let key = peaks::cache_key(file);
    if let Some(cached) = files.read_peaks(&key) {
        return Some(cached);
    }
    let decoded = peaks::decode(file).ok()?;
    let _ = files.write_peaks(&key, &decoded);
    Some(decoded)
}
