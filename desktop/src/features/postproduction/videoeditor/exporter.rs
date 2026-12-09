use crate::features::postproduction::videoeditor::acceleration::resolve_backend;
use crate::features::postproduction::videoeditor::acceleration::should_fall_back;
use crate::features::postproduction::videoeditor::acceleration::used_encoder;
use crate::features::postproduction::videoeditor::captions::timeline_cues;
use crate::features::postproduction::videoeditor::exports::container_stem_exists;
use crate::features::postproduction::videoeditor::exports::export_stem;
use crate::features::postproduction::videoeditor::exports::is_audio_only;
use crate::features::postproduction::videoeditor::exports::render_summary;
use crate::features::postproduction::videoeditor::files::EncoderFiles;
use crate::features::postproduction::videoeditor::models::EncoderBackend;
use crate::features::postproduction::videoeditor::models::EncoderExportSettings;
use crate::features::postproduction::videoeditor::models::EncoderHardware;
use crate::features::postproduction::videoeditor::models::EncoderRenderStatus;
use crate::features::postproduction::videoeditor::models::RenderJobFile;
use crate::features::postproduction::videoeditor::render::BURN_FILE;
use crate::features::postproduction::videoeditor::render::RenderInput;
use crate::features::postproduction::videoeditor::render::RenderPlan;
use crate::features::postproduction::videoeditor::render::build_render;
use crate::features::postproduction::videoeditor::runner::RunError;
use crate::features::postproduction::videoeditor::runner::run_ffmpeg;
use crate::features::postproduction::videoeditor::service::EncoderWorkspace;
use crate::features::postproduction::videoeditor::service::ResolvedMedia;
use crate::features::postproduction::videoeditor::spectrum_export::SpectrumJob;
use crate::features::postproduction::videoeditor::spectrum_export::SpectrumRender;
use crate::features::postproduction::videoeditor::spectrum_export::prerender_spectra;
use crate::features::postproduction::videoeditor::timeline::render_range;
use crate::features::production::audiobook::subtitles::Cue;
use crate::features::production::audiobook::subtitles::parse_srt;
use crate::features::production::audiobook::subtitles::srt_text;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use crate::shared::files::remove_dir_if_exists;
use crate::shared::files::remove_if_exists;
use std::collections::HashMap;
use std::collections::HashSet;
use std::fs;
use std::path::Path;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::Ordering;
use std::time::Duration;
use std::time::Instant;

const GRAPH_FILE: &str = "graph.txt";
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
    pub workspace: &'a EncoderWorkspace,
    pub hardware: &'a [EncoderHardware],
    pub project_id: i64,
    pub render_id: i64,
    pub cancel: &'a AtomicBool,
    pub log: &'a dyn Fn(&str),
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
    subtitles: Option<PathBuf>,
}

struct Output {
    stem: String,
    path: PathBuf,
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

pub fn export_render(context: &ExportContext<'_>) -> Result<(), ExportError> {
    let outcome = begin(context).and_then(|()| run_export(context));
    let settled =
        context
            .workspace
            .update_render(context.project_id, context.render_id, |render| {
                match &outcome {
                    Ok(finished) => {
                        render.status = EncoderRenderStatus::Done;
                        render.progress = 1.0;
                        render.size_bytes =
                            fs::metadata(&finished.path).map_or(0, |meta| meta.len());
                        render.path = Some(finished.path.to_string_lossy().into_owned());
                        render.subtitle_path = finished
                            .subtitles
                            .as_ref()
                            .map(|path| path.to_string_lossy().into_owned());
                        render.error = None;
                    }
                    Err(ExportError::Cancelled) => render.status = EncoderRenderStatus::Cancelled,
                    Err(ExportError::Failed(detail)) => {
                        render.status = EncoderRenderStatus::Failed;
                        render.error = Some(detail.clone());
                    }
                }
                render.eta_sec = 0;
            });
    settled.map_err(ExportError::from)?;
    outcome.map(|_| ())
}

fn begin(context: &ExportContext<'_>) -> Result<(), ExportError> {
    let started =
        context
            .workspace
            .update_render(context.project_id, context.render_id, |render| {
                let queued = render.status == EncoderRenderStatus::Queued;
                if queued {
                    render.status = EncoderRenderStatus::Running;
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
    let settings = &job.settings;
    let clips = &job.timeline.clips;
    let tracks = &job.timeline.tracks;
    let range = render_range(settings, clips);
    let ids: HashSet<String> = clips.iter().map(|clip| clip.media_id.clone()).collect();
    let ids: Vec<String> = ids.into_iter().collect();
    let media = context.workspace.resolve_media(context.project_id, &ids)?;
    require_running(context)?;
    let audio_only = is_audio_only(settings);
    let wants_cues = settings.sidecar_subtitles || (settings.burn_subtitles && !audio_only);
    let cues = if wants_cues {
        timeline_cues(tracks, clips, &media_cues(&media), &range)
    } else {
        Vec::new()
    };
    let burn = settings.burn_subtitles && !audio_only && !cues.is_empty();
    let backend = resolve_backend(settings, context.hardware)?;
    let output = reserve_output(&files, settings)?;
    let scratch = files.scratch_dir(context.render_id);
    let spectra = match prerender(context, &job, &media, &scratch) {
        Ok(spectra) => spectra,
        Err(error) => {
            let _ = remove_dir_if_exists(&scratch);
            return Err(error);
        }
    };
    let input = RenderInput {
        settings,
        tracks,
        clips,
        media: &media,
        range,
        burn_subtitles: burn,
        backend,
        spectra: &spectra,
    };
    let encoded = encode_with_fallback(
        context,
        &input,
        &scratch,
        &output.path,
        burn.then_some(cues.as_slice()),
    );
    let _ = remove_dir_if_exists(&scratch);
    if let Err(error) = encoded {
        let _ = remove_if_exists(&output.path);
        return Err(error);
    }
    let subtitles = write_sidecar(&output, settings, &cues)?;
    Ok(Finished {
        path: output.path,
        subtitles,
    })
}

fn prerender(
    context: &ExportContext<'_>,
    job: &RenderJobFile,
    media: &HashMap<String, ResolvedMedia>,
    scratch: &Path,
) -> Result<HashMap<String, SpectrumRender>, ExportError> {
    let timeline = &job.timeline;
    let spectra = prerender_spectra(&SpectrumJob {
        settings: &job.settings,
        sequence_height: timeline.sequence.height,
        tracks: &timeline.tracks,
        clips: &timeline.clips,
        media,
        range: render_range(&job.settings, &timeline.clips),
        scratch,
        cancel: context.cancel,
        log: context.log,
    })?;
    Ok(spectra)
}

fn require_running(context: &ExportContext<'_>) -> Result<(), ExportError> {
    if context.cancel.load(Ordering::SeqCst) {
        Err(ExportError::Cancelled)
    } else {
        Ok(())
    }
}

fn media_cues(media: &HashMap<String, ResolvedMedia>) -> HashMap<String, Vec<Cue>> {
    media
        .iter()
        .filter_map(|(id, item)| {
            let text = fs::read_to_string(item.subtitles.as_ref()?).ok()?;
            Some((id.clone(), parse_srt(&text)))
        })
        .collect()
}

fn reserve_output(files: &EncoderFiles, settings: &EncoderExportSettings) -> AppResult<Output> {
    let exports = files.exports_dir();
    fs::create_dir_all(&exports)?;
    let wanted = export_stem(&settings.file_name)?;
    let extension = settings.container.extension();
    let stem = (1..)
        .map(|attempt| numbered_stem(&wanted, attempt))
        .find(|stem| !container_stem_exists(&exports, stem, extension))
        .unwrap_or(wanted);
    let path = exports.join(format!("{stem}.{extension}"));
    Ok(Output { stem, path })
}

fn numbered_stem(stem: &str, attempt: u32) -> String {
    if attempt <= 1 {
        stem.to_string()
    } else {
        format!("{stem} ({attempt})")
    }
}

fn write_sidecar(
    output: &Output,
    settings: &EncoderExportSettings,
    cues: &[Cue],
) -> Result<Option<PathBuf>, ExportError> {
    if !settings.sidecar_subtitles || cues.is_empty() {
        return Ok(None);
    }
    let path = output.path.with_file_name(format!("{}.srt", output.stem));
    fs::write(&path, srt_text(cues))?;
    Ok(Some(path))
}

fn write_scratch(
    scratch: &Path,
    plan: &RenderPlan,
    burn: Option<&[Cue]>,
) -> Result<PathBuf, ExportError> {
    fs::create_dir_all(scratch)?;
    for text in &plan.texts {
        fs::write(scratch.join(&text.name), &text.content)?;
    }
    if let Some(cues) = burn {
        fs::write(scratch.join(BURN_FILE), srt_text(cues))?;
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
    burn: Option<&[Cue]>,
) -> Result<(), ExportError> {
    record_encoder(context, input)?;
    let plan = build_render(input)?;
    let failure = match encode(context, &plan, scratch, output, burn) {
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
        backend: EncoderBackend::Cpu,
        ..*input
    };
    record_encoder(context, &software)?;
    let plan = build_render(&software)?;
    let fresh = scratch.join(RETRY_DIR);
    encode(context, &plan, &fresh, output, burn).map_err(|failure| failure.error)
}

fn encode(
    context: &ExportContext<'_>,
    plan: &RenderPlan,
    scratch: &Path,
    output: &Path,
    burn: Option<&[Cue]>,
) -> Result<(), Failure> {
    let script = write_scratch(scratch, plan, burn).map_err(Failure::early)?;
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
