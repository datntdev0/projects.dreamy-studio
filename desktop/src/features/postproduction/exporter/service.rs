use crate::features::library::sounds;
use crate::features::postproduction::exporter::acceleration::resolve_backend;
use crate::features::postproduction::exporter::acceleration::used_encoder;
use crate::features::postproduction::exporter::assemble::AssembleSegment;
use crate::features::postproduction::exporter::assemble::AssembleSource;
use crate::features::postproduction::exporter::assemble::assemble_file;
use crate::features::postproduction::exporter::audio_stream::fill_audio_flag;
use crate::features::postproduction::exporter::catalog::CatalogInput;
use crate::features::postproduction::exporter::catalog::CatalogItem;
use crate::features::postproduction::exporter::catalog::LIBRARY_SOUND_PREFIX;
use crate::features::postproduction::exporter::catalog::NarrationSource;
use crate::features::postproduction::exporter::catalog::STORYBOOK_PREFIX;
use crate::features::postproduction::exporter::catalog::UnitInfo;
use crate::features::postproduction::exporter::catalog::apply_prepared;
use crate::features::postproduction::exporter::catalog::build_catalog;
use crate::features::postproduction::exporter::catalog::import_item;
use crate::features::postproduction::exporter::catalog::prepared_meta;
use crate::features::postproduction::exporter::catalog::project_units;
use crate::features::postproduction::exporter::episodes::episode_book;
use crate::features::postproduction::exporter::episodes::last_episode_id;
use crate::features::postproduction::exporter::episodes::planned_episodes;
use crate::features::postproduction::exporter::episodes::prune_timelines;
use crate::features::postproduction::exporter::exports::export_stem;
use crate::features::postproduction::exporter::exports::render_summary;
use crate::features::postproduction::exporter::exports::require_valid_settings;
use crate::features::postproduction::exporter::files::ExporterFiles;
use crate::features::postproduction::exporter::imports::import_images;
use crate::features::postproduction::exporter::mixdown::MixdownRequest;
use crate::features::postproduction::exporter::mixdown::build_mixdown;
use crate::features::postproduction::exporter::models::EPISODES_SCHEMA;
use crate::features::postproduction::exporter::models::EXPORTER_SCHEMA;
use crate::features::postproduction::exporter::models::EpisodesFile;
use crate::features::postproduction::exporter::models::ExportSettings;
use crate::features::postproduction::exporter::models::ExporterAssembleRequest;
use crate::features::postproduction::exporter::models::ExporterAssembleSegment;
use crate::features::postproduction::exporter::models::ExporterClip;
use crate::features::postproduction::exporter::models::ExporterEpisode;
use crate::features::postproduction::exporter::models::ExporterEpisodeBook;
use crate::features::postproduction::exporter::models::ExporterEpisodePlan;
use crate::features::postproduction::exporter::models::ExporterFile;
use crate::features::postproduction::exporter::models::ExporterHardware;
use crate::features::postproduction::exporter::models::ExporterMedia;
use crate::features::postproduction::exporter::models::ExporterMediaKind;
use crate::features::postproduction::exporter::models::ExporterMediaSource;
use crate::features::postproduction::exporter::models::ExporterRender;
use crate::features::postproduction::exporter::models::ExporterRenderStatus;
use crate::features::postproduction::exporter::models::ExporterSpectrum;
use crate::features::postproduction::exporter::models::ExporterTimeline;
use crate::features::postproduction::exporter::models::ExporterUnit;
use crate::features::postproduction::exporter::models::ExporterWaveform;
use crate::features::postproduction::exporter::models::RenderJobFile;
use crate::features::postproduction::exporter::models::RendersFile;
use crate::features::postproduction::exporter::peaks;
use crate::features::postproduction::exporter::rules::missing_media;
use crate::features::postproduction::exporter::rules::normalize_transform;
use crate::features::postproduction::exporter::rules::require_valid_timeline;
use crate::features::postproduction::exporter::spectrum;
use crate::features::postproduction::exporter::spectrum::SPECTRUM_BANDS;
use crate::features::postproduction::exporter::spectrum::SPECTRUM_RATE;
use crate::features::postproduction::exporter::spectrum::SpectrumLevels;
use crate::features::postproduction::exporter::storyboard::StoryShot;
use crate::features::postproduction::exporter::storyboard::story_reels;
use crate::features::postproduction::exporter::timeline::render_range;
use crate::features::postproduction::exporter::waveform;
use crate::features::project::service::ProjectWorkspace;
use crate::features::workspace::inspector::WORKSPACE_DB_FILE;
use crate::features::workspace::repository::format_timestamp;
use crate::infra::storage::database::Database;
use crate::models::error::AppError;
use crate::models::error::AppErrorCode;
use crate::models::error::AppResult;
use crate::shared::files::remove_dir_if_exists;
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use chrono::Utc;
use std::collections::HashMap;
use std::collections::HashSet;
use std::path::Path;
use std::path::PathBuf;
use std::sync::Mutex;

static MIXDOWN_GATE: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone)]
pub struct ResolvedMedia {
    pub media: ExporterMedia,
    pub file: Option<PathBuf>,
    pub subtitles: Option<PathBuf>,
    pub shots: Vec<StoryShot>,
}

#[derive(Debug, Clone)]
pub struct ExporterWorkspace {
    projects: ProjectWorkspace,
}

impl ExporterWorkspace {
    pub fn new(projects: ProjectWorkspace) -> Self {
        Self { projects }
    }

    pub fn dir(&self) -> &Path {
        self.projects.dir()
    }

    pub fn files(&self, project_id: i64) -> AppResult<ExporterFiles> {
        self.projects
            .with_project(project_id, |_, dir| Ok(ExporterFiles::new(dir)))
    }

    pub fn get(
        &self,
        project_id: i64,
        episode: Option<&str>,
    ) -> AppResult<Option<ExporterTimeline>> {
        let input = self.input(project_id)?;
        let Some(file) = ExporterFiles::new(&input.current_dir()).read_timeline_of(episode)? else {
            return Ok(None);
        };
        Ok(Some(with_catalog(&input, file)?))
    }

    pub fn save(
        &self,
        project_id: i64,
        episode: Option<&str>,
        mut timeline: ExporterTimeline,
    ) -> AppResult<()> {
        require_valid_timeline(&timeline)?;
        timeline.clips.iter_mut().for_each(normalize_transform);
        let updated_at = if timeline.updated_at.is_empty() {
            now_text()
        } else {
            timeline.updated_at
        };
        let file = ExporterFile {
            schema: EXPORTER_SCHEMA,
            sequence: timeline.sequence,
            tracks: timeline.tracks,
            clips: timeline.clips,
            updated_at,
        };
        self.projects.with_project(project_id, |_, dir| {
            ExporterFiles::new(dir).write_timeline_of(episode, &file)
        })
    }

    pub fn episodes(&self, project_id: i64) -> AppResult<ExporterEpisodeBook> {
        self.projects.with_project(project_id, |_, dir| {
            let files = ExporterFiles::new(dir);
            episode_book(&files, &files.read_episodes()?)
        })
    }

    pub fn save_episodes(
        &self,
        project_id: i64,
        plan: ExporterEpisodePlan,
        episodes: Vec<ExporterEpisode>,
    ) -> AppResult<ExporterEpisodeBook> {
        let input = self.input(project_id)?;
        let units = project_units(&input.workspace_dir, &input.current, &input.current_dir())?;
        let known_units: HashSet<&str> = units.iter().map(|unit| unit.id.as_str()).collect();
        self.projects.with_project(project_id, |_, dir| {
            let files = ExporterFiles::new(dir);
            let stored = files.read_episodes()?;
            let planned = planned_episodes(&plan, episodes, &stored, &known_units)?;
            let file = EpisodesFile {
                schema: EPISODES_SCHEMA,
                last_id: last_episode_id(&stored, &planned),
                episodes: planned,
                plan,
                updated_at: now_text(),
            };
            files.write_episodes(&file)?;
            prune_timelines(&files, &stored.episodes, &file)?;
            episode_book(&files, &file)
        })
    }

    pub fn units(&self, project_id: i64) -> AppResult<Vec<ExporterUnit>> {
        let input = self.input(project_id)?;
        let dir = input.current_dir();
        let mut units = project_units(&input.workspace_dir, &input.current, &dir)?;
        units.sort_by_key(|unit| unit.no);
        let reels = story_reels(&dir, &units)?;
        Ok(units
            .into_iter()
            .map(|unit| ExporterUnit {
                frames: reels
                    .iter()
                    .find(|reel| reel.unit.id == unit.id)
                    .map_or(0, |reel| reel.shots.len()),
                chapter_from: unit.chapters.map(|span| span[0]),
                chapter_to: unit.chapters.map(|span| span[1]),
                id: unit.id,
                no: unit.no,
                title: unit.title,
            })
            .collect())
    }

    pub fn media(&self, project_id: i64) -> AppResult<Vec<ExporterMedia>> {
        let input = self.input(project_id)?;
        let files = ExporterFiles::new(&input.current_dir());
        Ok(build_catalog(&input)?
            .into_iter()
            .map(|item| media_with_audio(&files, item))
            .collect())
    }

    pub fn media_import(&self, project_id: i64, paths: &[String]) -> AppResult<Vec<ExporterMedia>> {
        let input = self.input(project_id)?;
        let files = ExporterFiles::new(&input.current_dir());
        let copies = import_images(&files.media_dir(), paths)?;
        Ok(copies
            .iter()
            .filter_map(|path| import_item(path))
            .map(|item| item.media)
            .collect())
    }

    pub fn media_prepare(&self, project_id: i64, media_id: &str) -> AppResult<ExporterMedia> {
        let input = self.input(project_id)?;
        let files = ExporterFiles::new(&input.current_dir());
        let mut item = find_item(build_catalog(&input)?, media_id)?;
        ensure_narration(&files, &mut item)?;
        fill_audio_flag(&files, &mut item);
        fill_peaks(&input, &files, &mut item);
        Ok(item.media)
    }

    pub fn media_waveform(&self, project_id: i64, media_id: &str) -> AppResult<ExporterWaveform> {
        let input = self.input(project_id)?;
        let files = ExporterFiles::new(&input.current_dir());
        let mut item = find_item(build_catalog(&input)?, media_id)?;
        if !has_timed_audio(&item.media) {
            return Ok(ExporterWaveform::empty(waveform::WAVEFORM_RATE));
        }
        ensure_narration(&files, &mut item)?;
        Ok(waveform::resolve(&files, item.file.as_deref()))
    }

    pub fn media_spectrum(&self, project_id: i64, media_id: &str) -> AppResult<ExporterSpectrum> {
        let input = self.input(project_id)?;
        let files = ExporterFiles::new(&input.current_dir());
        let mut item = find_item(build_catalog(&input)?, media_id)?;
        if item.media.kind != ExporterMediaKind::Audio {
            return Ok(spectrum_of(&SpectrumLevels::default()));
        }
        ensure_narration(&files, &mut item)?;
        let levels = match item.file.as_deref() {
            Some(file) => spectrum::resolve(&files, file)
                .map_err(|detail| AppError::new(AppErrorCode::BackendFailed, detail))?,
            None => SpectrumLevels::default(),
        };
        Ok(spectrum_of(&levels))
    }

    pub fn resolve_media(
        &self,
        project_id: i64,
        media_ids: &[String],
    ) -> AppResult<HashMap<String, ResolvedMedia>> {
        let input = self.input(project_id)?;
        let files = ExporterFiles::new(&input.current_dir());
        let wanted: HashSet<&str> = media_ids.iter().map(String::as_str).collect();
        let mut resolved = HashMap::new();
        for mut item in build_catalog(&input)? {
            if wanted.contains(item.media.id.as_str()) {
                ensure_narration(&files, &mut item)?;
                fill_audio_flag(&files, &mut item);
                resolved.insert(item.media.id.clone(), resolved_of(item));
            }
        }
        Ok(resolved)
    }

    pub fn assemble(
        &self,
        project_id: i64,
        episode: Option<&str>,
        request: &ExporterAssembleRequest,
    ) -> AppResult<ExporterTimeline> {
        require_distinct_units(&request.segments)?;
        let input = self.input(project_id)?;
        let dir = input.current_dir();
        let files = ExporterFiles::new(&dir);
        files.require_timeline_of(episode)?;
        let units = project_units(&input.workspace_dir, &input.current, &dir)?;
        let mut catalog = build_catalog(&input)?;
        let mut segments = Vec::with_capacity(request.segments.len());
        for segment in &request.segments {
            let unit = find_unit(&units, &segment.unit_id)?;
            segments.push(assemble_segment(&files, &mut catalog, unit, segment)?);
        }
        let file = assemble_file(&segments, now_text());
        self.persist(project_id, episode, &input, file)
    }

    pub fn list_renders(&self, project_id: i64) -> AppResult<Vec<ExporterRender>> {
        let input = self.input(project_id)?;
        let mut renders = ExporterFiles::new(&input.current_dir())
            .read_renders()?
            .renders;
        renders.sort_by_key(|render| std::cmp::Reverse(render.id));
        Ok(renders)
    }

    pub fn render(&self, project_id: i64, render_id: i64) -> AppResult<ExporterRender> {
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
            let files = ExporterFiles::new(dir);
            let mut file = files.read_renders()?;
            let outcome = change(&mut file);
            files.write_renders(&file)?;
            Ok(outcome)
        })
    }

    pub fn create_render(
        &self,
        project_id: i64,
        settings: ExportSettings,
        hardware: &[ExporterHardware],
    ) -> AppResult<ExporterRender> {
        require_valid_settings(&settings)?;
        let backend = resolve_backend(&settings, hardware)?;
        let stem = export_stem(&settings.file_name)?;
        let timeline = self.saved_timeline(project_id, settings.episode_id.as_deref())?;
        let duration_ms = render_range(&settings, &timeline.clips).duration_ms();
        if duration_ms <= 0 {
            return Err(AppError::invalid("there is nothing to render"));
        }
        let record = ExporterRender {
            file_name: stem,
            preset_id: settings.preset_id.clone(),
            summary: render_summary(&settings, backend),
            video_encoder: used_encoder(&settings, backend),
            status: ExporterRenderStatus::Queued,
            duration_ms,
            created_at: now_text(),
            episode_id: settings.episode_id.clone(),
            ..ExporterRender::default()
        };
        let created = self.update_renders(project_id, |file| push_record(file, record))?;
        let job = RenderJobFile { settings, timeline };
        let saved = self.projects.with_project(project_id, |_, dir| {
            ExporterFiles::new(dir).write_render_job(created.id, &job)
        });
        match saved {
            Ok(()) => Ok(created),
            Err(error) => {
                self.fail_render(project_id, created.id, &error.detail)?;
                Err(error)
            }
        }
    }

    fn saved_timeline(&self, project_id: i64, episode: Option<&str>) -> AppResult<ExporterFile> {
        let file = self.projects.with_project(project_id, |_, dir| {
            ExporterFiles::new(dir).read_timeline_of(episode)
        })?;
        file.ok_or_else(|| AppError::invalid("the timeline is empty"))
    }

    pub fn render_job(&self, project_id: i64, render_id: i64) -> AppResult<RenderJobFile> {
        let job = self.projects.with_project(project_id, |_, dir| {
            ExporterFiles::new(dir).read_render_job(render_id)
        })?;
        job.ok_or_else(|| AppError::not_found(format!("render {render_id} has no job file")))
    }

    pub fn update_render<T>(
        &self,
        project_id: i64,
        render_id: i64,
        change: impl FnOnce(&mut ExporterRender) -> T,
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
            render.status = ExporterRenderStatus::Failed;
            render.error = Some(detail.to_string());
        })
    }

    pub fn attach_pipeline(
        &self,
        project_id: i64,
        render_id: i64,
        pipeline_id: i64,
    ) -> AppResult<ExporterRender> {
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
        let files = self.files(project_id)?;
        let orphans: Vec<i64> = self
            .list_renders(project_id)?
            .iter()
            .filter(|render| is_orphan(render, &is_running))
            .map(|render| render.id)
            .collect();
        if orphans.is_empty() {
            return Ok(());
        }
        for render_id in orphans {
            let _ = remove_dir_if_exists(&files.scratch_dir(render_id));
        }
        self.update_renders(project_id, |file| {
            for render in &mut file.renders {
                if is_orphan(render, &is_running) {
                    render.status = ExporterRenderStatus::Failed;
                    render.error = Some(INTERRUPTED.to_string());
                }
            }
        })
    }

    pub fn cleanup_output(&self, project_id: i64) -> AppResult<()> {
        self.projects.with_project(project_id, |_, dir| {
            let files = ExporterFiles::new(dir);
            let mut file = files.read_renders()?;
            if file.renders.iter().any(|render| render.status.is_active()) {
                return Err(AppError::invalid(
                    "stop the running renders before cleaning up the output",
                ));
            }
            files.delete_output()?;
            if file.renders.is_empty() {
                return Ok(());
            }
            file.renders.iter_mut().for_each(forget_missing_output);
            files.write_renders(&file)
        })
    }

    pub fn cancel_target(&self, project_id: i64, render_id: i64) -> AppResult<Option<i64>> {
        self.update_render(project_id, render_id, |render| {
            let waiting = render.status == ExporterRenderStatus::Queued;
            if waiting {
                render.status = ExporterRenderStatus::Cancelled;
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

    fn persist(
        &self,
        project_id: i64,
        episode: Option<&str>,
        input: &CatalogInput,
        file: ExporterFile,
    ) -> AppResult<ExporterTimeline> {
        let timeline = with_catalog(input, file.clone())?;
        require_valid_timeline(&timeline)?;
        self.projects.with_project(project_id, |_, dir| {
            ExporterFiles::new(dir).write_timeline_of(episode, &file)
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

fn is_orphan(render: &ExporterRender, is_running: &impl Fn(i64) -> bool) -> bool {
    let detached = render.pipeline_id.is_some_and(|id| !is_running(id));
    render.status.is_active() && detached
}

fn forget_missing_output(render: &mut ExporterRender) {
    render.path.take_if(is_missing);
    render.subtitle_path.take_if(is_missing);
}

fn is_missing(path: &mut String) -> bool {
    !Path::new(path).exists()
}

fn push_record(file: &mut RendersFile, mut record: ExporterRender) -> ExporterRender {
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

fn require_distinct_units(segments: &[ExporterAssembleSegment]) -> AppResult<()> {
    if segments.is_empty() {
        return Err(AppError::invalid("select at least one unit to assemble"));
    }
    let mut seen = HashSet::new();
    match segments
        .iter()
        .find(|segment| !seen.insert(segment.unit_id.as_str()))
    {
        Some(segment) => Err(AppError::invalid(format!(
            "unit {} is selected more than once",
            segment.unit_id
        ))),
        None => Ok(()),
    }
}

fn find_unit<'a>(units: &'a [UnitInfo], unit_id: &str) -> AppResult<&'a UnitInfo> {
    units
        .iter()
        .find(|unit| unit.id == unit_id)
        .ok_or_else(|| AppError::not_found(format!("unit {unit_id} does not exist")))
}

fn assemble_segment(
    files: &ExporterFiles,
    catalog: &mut [CatalogItem],
    unit: &UnitInfo,
    segment: &ExporterAssembleSegment,
) -> AppResult<AssembleSegment> {
    let story = story_source(catalog, unit);
    let narration = match segment.narration_media_id.as_deref() {
        Some(media_id) => Some(narration_source(files, catalog, media_id)?),
        None => None,
    };
    if story.is_none() && narration.is_none() {
        return Err(AppError::invalid(format!(
            "unit {} has neither storybook images nor narration",
            unit.id
        )));
    }
    Ok(AssembleSegment {
        title: unit.title.clone(),
        story,
        narration,
    })
}

fn story_source(catalog: &[CatalogItem], unit: &UnitInfo) -> Option<AssembleSource> {
    let media_id = format!("{STORYBOOK_PREFIX}{}", unit.id);
    catalog
        .iter()
        .find(|item| item.media.id == media_id)
        .map(source_of)
}

fn narration_source(
    files: &ExporterFiles,
    catalog: &mut [CatalogItem],
    media_id: &str,
) -> AppResult<AssembleSource> {
    let item = catalog
        .iter_mut()
        .find(|item| item.media.id == media_id)
        .ok_or_else(|| AppError::not_found(format!("media {media_id} does not exist")))?;
    if item.narration.is_none() {
        return Err(AppError::invalid(format!(
            "media {media_id} is not a narration"
        )));
    }
    let _ = ensure_narration(files, item);
    Ok(source_of(item))
}

fn source_of(item: &CatalogItem) -> AssembleSource {
    AssembleSource {
        media_id: item.media.id.clone(),
        duration_ms: item.media.duration_ms,
    }
}

fn find_item(items: Vec<CatalogItem>, media_id: &str) -> AppResult<CatalogItem> {
    items
        .into_iter()
        .find(|item| item.media.id == media_id)
        .ok_or_else(|| AppError::not_found(format!("media {media_id} does not exist")))
}

fn media_with_audio(files: &ExporterFiles, mut item: CatalogItem) -> ExporterMedia {
    fill_audio_flag(files, &mut item);
    item.media
}

fn with_catalog(input: &CatalogInput, file: ExporterFile) -> AppResult<ExporterTimeline> {
    let files = ExporterFiles::new(&input.current_dir());
    let mut media: Vec<ExporterMedia> = build_catalog(input)?
        .into_iter()
        .map(|item| media_with_audio(&files, item))
        .collect();
    attach_missing(&mut media, &file.clips);
    Ok(ExporterTimeline {
        sequence: file.sequence,
        media,
        tracks: file.tracks,
        clips: file.clips,
        updated_at: file.updated_at,
    })
}

fn attach_missing(media: &mut Vec<ExporterMedia>, clips: &[ExporterClip]) {
    let mut known: HashSet<String> = media.iter().map(|entry| entry.id.clone()).collect();
    for clip in clips {
        if known.insert(clip.media_id.clone()) {
            media.push(missing_media(&clip.media_id));
        }
    }
}

fn ensure_narration(files: &ExporterFiles, item: &mut CatalogItem) -> AppResult<()> {
    let Some(narration) = item.narration.take() else {
        return Ok(());
    };
    let built = build_when_stale(files, &narration);
    apply_prepared(files, item, &narration);
    item.narration = Some(narration);
    built
}

fn build_when_stale(files: &ExporterFiles, narration: &NarrationSource) -> AppResult<()> {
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

fn spectrum_of(levels: &SpectrumLevels) -> ExporterSpectrum {
    ExporterSpectrum {
        rate: SPECTRUM_RATE,
        bands: SPECTRUM_BANDS,
        levels: STANDARD.encode(levels.bytes()),
    }
}

fn has_timed_audio(media: &ExporterMedia) -> bool {
    matches!(
        media.kind,
        ExporterMediaKind::Audio | ExporterMediaKind::Video
    )
}

fn fill_peaks(input: &CatalogInput, files: &ExporterFiles, item: &mut CatalogItem) {
    if !has_timed_audio(&item.media) || item.media.peaks.is_some() {
        return;
    }
    item.media.peaks = library_peaks(input, &item.media).or_else(|| decoded_peaks(files, item));
}

fn library_peaks(input: &CatalogInput, media: &ExporterMedia) -> Option<Vec<f32>> {
    if media.source != ExporterMediaSource::Library {
        return None;
    }
    let id: i64 = media.id.strip_prefix(LIBRARY_SOUND_PREFIX)?.parse().ok()?;
    let db = Database::open_read_only(&input.workspace_dir.join(WORKSPACE_DB_FILE)).ok()?;
    let levels = sounds::peaks(db.connection(), id).ok()?;
    (!levels.is_empty()).then(|| peaks::from_levels(&levels))
}

fn decoded_peaks(files: &ExporterFiles, item: &CatalogItem) -> Option<Vec<f32>> {
    let file = item.file.as_deref()?;
    let key = peaks::cache_key(file);
    if let Some(cached) = files.read_peaks(&key) {
        return Some(cached);
    }
    let decoded = peaks::decode(file).ok()?;
    let _ = files.write_peaks(&key, &decoded);
    Some(decoded)
}
