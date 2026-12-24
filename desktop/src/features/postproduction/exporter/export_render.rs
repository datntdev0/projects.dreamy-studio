use crate::features::postproduction::exporter::acceleration::resolve_backend;
use crate::features::postproduction::exporter::acceleration::should_fall_back;
use crate::features::postproduction::exporter::acceleration::used_encoder;
use crate::features::postproduction::exporter::captions::media_cues;
use crate::features::postproduction::exporter::captions::timeline_cues;
use crate::features::postproduction::exporter::exports::ExportOutput;
use crate::features::postproduction::exporter::exports::render_summary;
use crate::features::postproduction::exporter::exports::reserve_export;
use crate::features::postproduction::exporter::exports::write_export_sidecar;
use crate::features::postproduction::exporter::files::ExporterFiles;
use crate::features::postproduction::exporter::models::ExportSettings;
use crate::features::postproduction::exporter::models::ExporterBackend;
use crate::features::postproduction::exporter::models::ExporterFormat;
use crate::features::postproduction::exporter::models::ExporterHardware;
use crate::features::postproduction::exporter::models::ExporterRenderStatus;
use crate::features::postproduction::exporter::models::RenderJobFile;
use crate::features::postproduction::exporter::raw_export::RawAsset;
use crate::features::postproduction::exporter::raw_export::raw_assets;
use crate::features::postproduction::exporter::raw_export::reserve_folder;
use crate::features::postproduction::exporter::render::RenderInput;
use crate::features::postproduction::exporter::render::RenderPlan;
use crate::features::postproduction::exporter::render::build_render;
use crate::features::postproduction::exporter::runner::RunError;
use crate::features::postproduction::exporter::runner::run_ffmpeg;
use crate::features::postproduction::exporter::service::ExporterWorkspace;
use crate::features::postproduction::exporter::spectrum_render::SpectrumRequest;
use crate::features::postproduction::exporter::spectrum_render::render_spectrums;
use crate::features::postproduction::exporter::storyboard::expand_reels;
use crate::features::postproduction::exporter::timeline::render_range;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use crate::shared::files::remove_dir_if_exists;
use crate::shared::files::remove_if_exists;
use std::collections::HashSet;
use std::fs;
use std::path::Path;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::Ordering;
use std::time::Duration;
use std::time::Instant;

const GRAPH_FILE: &str = "graph.txt";
const NO_SOURCES: &str = "the timeline uses no source files";
const RETRY_DIR: &str = "retry";
const PERSIST_INTERVAL: Duration = Duration::from_millis(500);
const LOG_LIMIT: usize = 4000;
const MICROS: f64 = 1000.0;
const PERCENT: f64 = 100.0;
const MAX_LIVE_FRACTION: f64 = 0.99;
const MIN_ETA_FRACTION: f64 = 0.005;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ExportError {
    Cancelled,
    Failed(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExportStage {
    Prepare,
    Encode,
    Finish,
}

impl ExportStage {
    pub const ALL: [Self; 3] = [Self::Prepare, Self::Encode, Self::Finish];

    pub fn id(self) -> &'static str {
        match self {
            Self::Prepare => "prepare",
            Self::Encode => "encode",
            Self::Finish => "finish",
        }
    }
}

impl From<AppError> for ExportError {
    fn from(error: AppError) -> Self {
        Self::Failed(error.detail)
    }
}

impl From<RunError> for ExportError {
    fn from(error: RunError) -> Self {
        match error {
            RunError::Cancelled => Self::Cancelled,
            RunError::Failed(detail) => Self::Failed(detail),
        }
    }
}

impl From<std::io::Error> for ExportError {
    fn from(error: std::io::Error) -> Self {
        Self::Failed(error.to_string())
    }
}

pub struct ExportContext<'a> {
    pub workspace: &'a ExporterWorkspace,
    pub hardware: &'a [ExporterHardware],
    pub project_id: i64,
    pub render_id: i64,
    pub cancel: &'a AtomicBool,
    pub log: &'a dyn Fn(&str),
    pub enter: &'a dyn Fn(ExportStage),
    pub progress: &'a dyn Fn(u8),
}

struct Failure {
    error: ExportError,
    percent: u8,
}

impl Failure {
    fn early(error: impl Into<ExportError>) -> Self {
        Self {
            error: error.into(),
            percent: 0,
        }
    }
}

struct Finished {
    path: PathBuf,
    size_bytes: u64,
    subtitles: Option<PathBuf>,
}

struct Meter<'a> {
    context: &'a ExportContext<'a>,
    total_us: f64,
    started: Instant,
    persisted: Option<Instant>,
    percent: u8,
}

impl<'a> Meter<'a> {
    fn new(context: &'a ExportContext<'a>, duration_ms: i64) -> Self {
        Self {
            context,
            total_us: duration_ms as f64 * MICROS,
            started: Instant::now(),
            persisted: None,
            percent: 0,
        }
    }

    fn update(&mut self, position_us: i64) {
        let fraction = (position_us as f64 / self.total_us).clamp(0.0, MAX_LIVE_FRACTION);
        let percent = (fraction * PERCENT) as u8;
        if percent != self.percent {
            self.percent = percent;
            (self.context.progress)(percent);
        }
        let due = self
            .persisted
            .is_none_or(|moment| moment.elapsed() >= PERSIST_INTERVAL);
        if due && position_us > 0 {
            self.persisted = Some(Instant::now());
            self.persist(fraction);
        }
    }

    fn persist(&self, fraction: f64) {
        let eta = if fraction >= MIN_ETA_FRACTION {
            self.started.elapsed().as_secs_f64() * (1.0 - fraction) / fraction
        } else {
            0.0
        };
        let context = self.context;
        let _ = context
            .workspace
            .update_render(context.project_id, context.render_id, |render| {
                render.progress = fraction;
                render.eta_sec = eta.round() as i64;
            });
    }
}

pub fn export_render(context: &ExportContext<'_>) -> Result<String, ExportError> {
    (context.enter)(ExportStage::Prepare);
    let outcome = begin(context).and_then(|()| run_export(context));
    let settled =
        context
            .workspace
            .update_render(context.project_id, context.render_id, |render| {
                match &outcome {
                    Ok(finished) => {
                        render.status = ExporterRenderStatus::Done;
                        render.progress = 1.0;
                        render.size_bytes = finished.size_bytes;
                        render.path = Some(finished.path.to_string_lossy().into_owned());
                        render.subtitle_path = finished
                            .subtitles
                            .as_ref()
                            .map(|path| path.to_string_lossy().into_owned());
                        render.error = None;
                    }
                    Err(ExportError::Cancelled) => render.status = ExporterRenderStatus::Cancelled,
                    Err(ExportError::Failed(detail)) => {
                        render.status = ExporterRenderStatus::Failed;
                        render.error = Some(detail.clone());
                    }
                }
                render.eta_sec = 0;
                render.summary.clone()
            });
    let summary = settled.map_err(ExportError::from)?;
    outcome.map(|finished| format!("{} · {summary}", file_name_of(&finished.path)))
}

fn file_name_of(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn begin(context: &ExportContext<'_>) -> Result<(), ExportError> {
    let started =
        context
            .workspace
            .update_render(context.project_id, context.render_id, |render| {
                let queued = render.status == ExporterRenderStatus::Queued;
                if queued {
                    render.status = ExporterRenderStatus::Running;
                    render.progress = 0.0;
                }
                queued
            })?;
    if started && !context.cancel.load(Ordering::SeqCst) {
        Ok(())
    } else {
        Err(ExportError::Cancelled)
    }
}

fn run_export(context: &ExportContext<'_>) -> Result<Finished, ExportError> {
    let job = context
        .workspace
        .render_job(context.project_id, context.render_id)?;
    let files = context.workspace.files(context.project_id)?;
    let scratch = files.scratch_dir(context.render_id);
    let finished = render_job(context, &job, &files, &scratch);
    let _ = remove_dir_if_exists(&scratch);
    finished
}

fn render_job(
    context: &ExportContext<'_>,
    job: &RenderJobFile,
    files: &ExporterFiles,
    scratch: &Path,
) -> Result<Finished, ExportError> {
    let settings = &job.settings;
    let clips = &job.timeline.clips;
    let tracks = &job.timeline.tracks;
    let range = render_range(settings, clips);
    let ids: HashSet<String> = clips.iter().map(|clip| clip.media_id.clone()).collect();
    let ids: Vec<String> = ids.into_iter().collect();
    let resolved = context.workspace.resolve_media(context.project_id, &ids)?;
    require_running(context)?;
    if settings.format == ExporterFormat::Raw {
        let assets = raw_assets(clips, &resolved);
        return export_raw(context, &assets, files, &settings.file_name);
    }
    let expanded = expand_reels(clips, &resolved);
    let backend = resolve_backend(settings, context.hardware)?;
    let expanded = render_spectrums(
        &SpectrumRequest {
            files,
            scratch,
            settings,
            tracks,
            range,
            cancel: context.cancel,
            log: context.log,
        },
        expanded,
    )?;
    let (clips, media) = (&expanded.clips, &expanded.media);
    let cues = if settings.sidecar_subtitles {
        timeline_cues(tracks, clips, &media_cues(media), &range)
    } else {
        Vec::new()
    };
    let output = reserve_output(files, settings)?;
    let input = RenderInput {
        settings,
        tracks,
        clips,
        media,
        range,
        backend,
    };
    if let Err(error) = encode_with_fallback(context, &input, scratch, &output.path) {
        let _ = remove_if_exists(&output.path);
        return Err(error);
    }
    (context.enter)(ExportStage::Finish);
    let subtitles = write_export_sidecar(&output, settings, &cues)?;
    Ok(Finished {
        size_bytes: fs::metadata(&output.path).map_or(0, |meta| meta.len()),
        path: output.path,
        subtitles,
    })
}

fn export_raw(
    context: &ExportContext<'_>,
    assets: &[RawAsset],
    files: &ExporterFiles,
    file_name: &str,
) -> Result<Finished, ExportError> {
    let folder = reserve_folder(&files.output_dir(), file_name)?;
    (context.enter)(ExportStage::Encode);
    match copy_assets(context, assets, &folder) {
        Ok(size_bytes) => {
            (context.enter)(ExportStage::Finish);
            Ok(Finished {
                path: folder,
                size_bytes,
                subtitles: None,
            })
        }
        Err(error) => {
            let _ = remove_dir_if_exists(&folder);
            Err(error)
        }
    }
}

fn copy_assets(
    context: &ExportContext<'_>,
    assets: &[RawAsset],
    folder: &Path,
) -> Result<u64, ExportError> {
    let mut copied = 0;
    let mut size_bytes = 0;
    for (index, asset) in assets.iter().enumerate() {
        require_running(context)?;
        if asset.source.is_file() {
            size_bytes += asset.copy_into(folder)?;
            copied += 1;
        } else {
            (context.log)(&format!("missing source: {}", asset.source.display()));
        }
        (context.progress)((index * 100 / assets.len()) as u8);
    }
    if copied == 0 {
        return Err(ExportError::Failed(NO_SOURCES.to_string()));
    }
    (context.log)(&format!("copied {copied} of {} source files", assets.len()));
    Ok(size_bytes)
}

fn require_running(context: &ExportContext<'_>) -> Result<(), ExportError> {
    if context.cancel.load(Ordering::SeqCst) {
        Err(ExportError::Cancelled)
    } else {
        Ok(())
    }
}

fn reserve_output(files: &ExporterFiles, settings: &ExportSettings) -> AppResult<ExportOutput> {
    reserve_export(
        &files.output_dir(),
        &settings.file_name,
        settings.container.extension(),
    )
}

fn write_scratch(scratch: &Path, plan: &RenderPlan) -> Result<PathBuf, ExportError> {
    fs::create_dir_all(scratch)?;
    for text in &plan.texts {
        fs::write(scratch.join(&text.name), &text.content)?;
    }
    let script = scratch.join(GRAPH_FILE);
    fs::write(&script, &plan.graph)?;
    Ok(script)
}

fn record_encoder(context: &ExportContext<'_>, input: &RenderInput<'_>) -> Result<(), ExportError> {
    let video_encoder = used_encoder(input.settings, input.backend);
    let summary = render_summary(input.settings, input.backend);
    context
        .workspace
        .update_render(context.project_id, context.render_id, |render| {
            render.video_encoder = video_encoder;
            render.summary = summary;
        })?;
    Ok(())
}

fn encode_with_fallback(
    context: &ExportContext<'_>,
    input: &RenderInput<'_>,
    scratch: &Path,
    output: &Path,
) -> Result<(), ExportError> {
    record_encoder(context, input)?;
    let plan = build_render(input)?;
    let failure = match encode(context, &plan, scratch, output) {
        Ok(()) => return Ok(()),
        Err(failure) => failure,
    };
    let retry = match &failure.error {
        ExportError::Failed(detail) => should_fall_back(input.backend, failure.percent, detail),
        ExportError::Cancelled => false,
    };
    if !retry {
        return Err(failure.error);
    }
    let reason = match &failure.error {
        ExportError::Failed(detail) => detail.as_str(),
        ExportError::Cancelled => "",
    };
    (context.log)(&format!(
        "hardware encoding with {} failed at {}%: {reason}",
        used_encoder(input.settings, input.backend).unwrap_or_default(),
        failure.percent
    ));
    (context.log)("retrying on the CPU with a fresh scratch folder");
    let _ = remove_if_exists(output);
    let software = RenderInput {
        backend: ExporterBackend::Cpu,
        ..*input
    };
    record_encoder(context, &software)?;
    let plan = build_render(&software)?;
    let fresh = scratch.join(RETRY_DIR);
    encode(context, &plan, &fresh, output).map_err(|failure| failure.error)
}

fn encode(
    context: &ExportContext<'_>,
    plan: &RenderPlan,
    scratch: &Path,
    output: &Path,
) -> Result<(), Failure> {
    (context.enter)(ExportStage::Encode);
    let script = write_scratch(scratch, plan).map_err(Failure::early)?;
    let args = plan.ffmpeg_args(&script, output);
    let command: Vec<String> = args
        .iter()
        .map(|arg| arg.to_string_lossy().into_owned())
        .collect();
    let line = command.join(" ");
    (context.log)(&format!(
        "ffmpeg {}",
        line.chars().take(LOG_LIMIT).collect::<String>()
    ));
    let mut meter = Meter::new(context, plan.duration_ms);
    let ran = run_ffmpeg(&args, scratch, context.cancel, &mut |position| {
        meter.update(position);
    });
    ran.map_err(|error| Failure {
        error: error.into(),
        percent: meter.percent,
    })
}
