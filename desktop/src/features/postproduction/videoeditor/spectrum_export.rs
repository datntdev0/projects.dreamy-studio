use crate::features::postproduction::videoeditor::exports::is_audio_only;
use crate::features::postproduction::videoeditor::models::EncoderClip;
use crate::features::postproduction::videoeditor::models::EncoderExportSettings;
use crate::features::postproduction::videoeditor::models::EncoderMediaKind;
use crate::features::postproduction::videoeditor::models::EncoderSpectrum;
use crate::features::postproduction::videoeditor::models::EncoderTrack;
use crate::features::postproduction::videoeditor::models::EncoderTrackKind;
use crate::features::postproduction::videoeditor::rules::effective_spectrum;
use crate::features::postproduction::videoeditor::runner::RENDER_TIMEOUT;
use crate::features::postproduction::videoeditor::runner::RunError;
use crate::features::postproduction::videoeditor::runner::settle;
use crate::features::postproduction::videoeditor::service::ResolvedMedia;
use crate::features::postproduction::videoeditor::spectrum;
use crate::features::postproduction::videoeditor::spectrum::Analyzer;
use crate::features::postproduction::videoeditor::spectrum::SPECTRUM_RATE;
use crate::features::postproduction::videoeditor::spectrum_draw::Raster;
use crate::features::postproduction::videoeditor::spectrum_draw::Region;
use crate::features::postproduction::videoeditor::spectrum_draw::bounds;
use crate::features::postproduction::videoeditor::timeline::Placement;
use crate::features::postproduction::videoeditor::timeline::RenderRange;
use crate::features::postproduction::videoeditor::timeline::visible_tracks;
use crate::shared::ffmpeg;
use crate::shared::process::hide_window;
use crate::shared::process::join_text;
use crate::shared::process::spawn_reader;
use crate::shared::process::terminate;
use crate::shared::process::wait_cancellable;
use std::collections::HashMap;
use std::collections::HashSet;
use std::ffi::OsString;
use std::fs;
use std::io::Write;
use std::path::Path;
use std::path::PathBuf;
use std::process::Child;
use std::process::ChildStdin;
use std::process::Command;
use std::process::Stdio;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::Ordering;
use std::thread::JoinHandle;

const MS_PER_SECOND: f64 = 1000.0;
const FULL_PERCENT: f64 = 100.0;

#[derive(Debug, Clone)]
pub struct SpectrumRender {
    pub file: PathBuf,
    pub region: Region,
}

pub struct SpectrumJob<'a> {
    pub settings: &'a EncoderExportSettings,
    pub sequence_height: u32,
    pub tracks: &'a [EncoderTrack],
    pub clips: &'a [EncoderClip],
    pub media: &'a HashMap<String, ResolvedMedia>,
    pub range: RenderRange,
    pub scratch: &'a Path,
    pub cancel: &'a AtomicBool,
    pub log: &'a dyn Fn(&str),
}

#[derive(Default)]
struct SoundBank {
    decoded: HashMap<String, Option<Vec<i16>>>,
}

struct SpectrumClip<'a> {
    spectrum: EncoderSpectrum,
    analyzer: Analyzer,
    source: Option<&'a str>,
    frame: (u32, u32),
    scale: f32,
}

pub fn prerender_spectra(
    job: &SpectrumJob<'_>,
) -> Result<HashMap<String, SpectrumRender>, RunError> {
    let mut renders = HashMap::new();
    if is_audio_only(job.settings) {
        return Ok(renders);
    }
    let visible: HashSet<&str> = visible_tracks(job.tracks)
        .iter()
        .map(|track| track.id.as_str())
        .collect();
    let mut sounds = SoundBank::default();
    for clip in job.clips {
        let is_spectrum = job
            .media
            .get(&clip.media_id)
            .is_some_and(|media| media.media.kind == EncoderMediaKind::Spectrum);
        let Some(place) = job.range.place(clip) else {
            continue;
        };
        if is_spectrum && visible.contains(clip.track_id.as_str()) {
            let render = render_clip(job, &mut sounds, clip, place)?;
            renders.insert(clip.id.clone(), render);
        }
    }
    Ok(renders)
}

fn render_clip(
    job: &SpectrumJob<'_>,
    sounds: &mut SoundBank,
    clip: &EncoderClip,
    place: Placement,
) -> Result<SpectrumRender, RunError> {
    let painter = spectrum_clip(job, clip);
    let region = bounds(
        &painter.spectrum,
        painter.frame.0,
        painter.frame.1,
        painter.scale,
    );
    fs::create_dir_all(job.scratch).map_err(|error| RunError::Failed(error.to_string()))?;
    let file = job.scratch.join(format!("spectrum-{}.mov", clip.id));
    (job.log)(&format!(
        "rendering audio spectrum for clip {} at {}x{}+{}+{}",
        clip.id, region.width, region.height, region.left, region.top
    ));
    let mut child = spawn_encoder(region, job.settings.fps, &file)?;
    let errors = spawn_reader(child.stderr.take());
    let stdin = child.stdin.take();
    let written = write_frames(job, sounds, &painter, place, region, stdin);
    let status = match written {
        Ok(()) => wait_cancellable(&mut child, RENDER_TIMEOUT, job.cancel, &mut || {}),
        Err(error) => return Err(abandon(&mut child, error, errors)),
    };
    settle(status, &join_text(errors))?;
    (job.log)(&format!("rendered audio spectrum for clip {}", clip.id));
    Ok(SpectrumRender { file, region })
}

fn abandon(child: &mut Child, error: RunError, errors: JoinHandle<Vec<u8>>) -> RunError {
    terminate(child);
    let stderr = join_text(errors);
    match error {
        RunError::Cancelled => RunError::Cancelled,
        RunError::Failed(detail) => RunError::Failed(format!("{detail}: {}", stderr.trim())),
    }
}

fn spectrum_clip<'a>(job: &SpectrumJob<'a>, clip: &EncoderClip) -> SpectrumClip<'a> {
    let spectrum = effective_spectrum(clip);
    let source = job
        .tracks
        .iter()
        .find(|track| track.id == spectrum.track_id && track.kind == EncoderTrackKind::Audio)
        .map(|track| track.id.as_str());
    let settings = job.settings;
    SpectrumClip {
        analyzer: Analyzer::new(&spectrum, SPECTRUM_RATE),
        spectrum,
        source,
        frame: (settings.width, settings.height),
        scale: settings.height as f32 / job.sequence_height.max(1) as f32,
    }
}

fn encoder_args(region: Region, fps: f64, file: &Path) -> Vec<OsString> {
    let size = format!("{}x{}", region.width, region.height);
    let rate = fps.to_string();
    let mut args: Vec<OsString> = [
        "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", &size, "-r", &rate, "-i",
        "pipe:0", "-c:v", "qtrle", "-pix_fmt", "argb",
    ]
    .iter()
    .map(OsString::from)
    .collect();
    args.push(file.as_os_str().to_os_string());
    args
}

fn spawn_encoder(region: Region, fps: f64, file: &Path) -> Result<Child, RunError> {
    let sidecar = ffmpeg::sidecar_path().map_err(RunError::Failed)?;
    let mut command = Command::new(sidecar);
    command
        .args(encoder_args(region, fps, file))
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    hide_window(&mut command);
    command
        .spawn()
        .map_err(|error| RunError::Failed(error.to_string()))
}

fn frame_count(duration_ms: i64, fps: f64) -> u64 {
    (duration_ms as f64 * fps / MS_PER_SECOND).ceil() as u64 + 1
}

fn write_frames(
    job: &SpectrumJob<'_>,
    sounds: &mut SoundBank,
    painter: &SpectrumClip<'_>,
    place: Placement,
    region: Region,
    stdin: Option<ChildStdin>,
) -> Result<(), RunError> {
    let mut stdin =
        stdin.ok_or_else(|| RunError::Failed("ffmpeg input is unavailable".to_string()))?;
    let mut raster = Raster::new(region);
    let mut bytes = Vec::new();
    let fps = job.settings.fps;
    let start_ms = (job.range.start_ms + place.start_ms) as f64;
    for index in 0..frame_count(place.duration_ms, fps) {
        if job.cancel.load(Ordering::SeqCst) {
            return Err(RunError::Cancelled);
        }
        let time_ms = start_ms + index as f64 * MS_PER_SECOND / fps;
        let levels = levels_at(job, sounds, painter, time_ms);
        raster.paint(&levels, &painter.spectrum, painter.frame, painter.scale);
        raster.write_rgba(&mut bytes);
        stdin
            .write_all(&bytes)
            .map_err(|error| RunError::Failed(error.to_string()))?;
    }
    Ok(())
}

fn levels_at(
    job: &SpectrumJob<'_>,
    sounds: &mut SoundBank,
    painter: &SpectrumClip<'_>,
    time_ms: f64,
) -> Vec<f32> {
    let silence = || vec![0.0; painter.spectrum.bands as usize];
    let audio_ms = time_ms + painter.spectrum.offset_ms;
    let Some(clip) = painter
        .source
        .and_then(|track| covering(job.clips, track, audio_ms))
    else {
        return silence();
    };
    let Some(pcm) = sounds.pcm(job, &clip.media_id) else {
        return silence();
    };
    let media_ms = clip.in_ms as f64 + audio_ms - clip.start_ms as f64;
    painter
        .analyzer
        .levels(pcm, media_ms, clip.volume / FULL_PERCENT)
}

fn covering<'a>(clips: &'a [EncoderClip], track_id: &str, time_ms: f64) -> Option<&'a EncoderClip> {
    clips.iter().find(|clip| {
        let start = clip.start_ms as f64;
        clip.track_id == track_id && start <= time_ms && time_ms < start + clip.duration_ms as f64
    })
}

impl SoundBank {
    fn pcm(&mut self, job: &SpectrumJob<'_>, media_id: &str) -> Option<&[i16]> {
        if !self.decoded.contains_key(media_id) {
            let decoded = decode_media(job, media_id);
            self.decoded.insert(media_id.to_string(), decoded);
        }
        self.decoded.get(media_id)?.as_deref()
    }
}

fn decode_media(job: &SpectrumJob<'_>, media_id: &str) -> Option<Vec<i16>> {
    let file = job
        .media
        .get(media_id)
        .filter(|media| !media.media.missing)
        .and_then(|media| media.file.as_deref())?;
    match spectrum::decode(file) {
        Ok(pcm) => Some(pcm),
        Err(error) => {
            (job.log)(&format!(
                "audio spectrum cannot analyze {media_id}: {error}"
            ));
            None
        }
    }
}
