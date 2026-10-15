use crate::features::postproduction::exporter::catalog::SPECTRUM_PREFIX;
use crate::features::postproduction::exporter::exports::is_audio_only;
use crate::features::postproduction::exporter::files::ExporterFiles;
use crate::features::postproduction::exporter::models::ExportSettings;
use crate::features::postproduction::exporter::models::ExporterClip;
use crate::features::postproduction::exporter::models::ExporterFit;
use crate::features::postproduction::exporter::models::ExporterMedia;
use crate::features::postproduction::exporter::models::ExporterMediaKind;
use crate::features::postproduction::exporter::models::ExporterMediaSource;
use crate::features::postproduction::exporter::models::ExporterSpectrumStyle;
use crate::features::postproduction::exporter::models::ExporterTrack;
use crate::features::postproduction::exporter::render::Frame;
use crate::features::postproduction::exporter::render::even_size;
use crate::features::postproduction::exporter::render::frame_at;
use crate::features::postproduction::exporter::rules::clamped_transform;
use crate::features::postproduction::exporter::rules::parse_color;
use crate::features::postproduction::exporter::runner::RunError;
use crate::features::postproduction::exporter::runner::feed_ffmpeg;
use crate::features::postproduction::exporter::service::ResolvedMedia;
use crate::features::postproduction::exporter::spectrum;
use crate::features::postproduction::exporter::spectrum::SpectrumFrame;
use crate::features::postproduction::exporter::spectrum::SpectrumLevels;
use crate::features::postproduction::exporter::spectrum::silent_frame;
use crate::features::postproduction::exporter::spectrum_shape::SpectrumPainter;
use crate::features::postproduction::exporter::spectrum_shape::SpectrumShape;
use crate::features::postproduction::exporter::storyboard::ExpandedTimeline;
use crate::features::postproduction::exporter::timeline::Placement;
use crate::features::postproduction::exporter::timeline::RenderRange;
use crate::features::postproduction::exporter::timeline::visible_tracks;
use std::collections::HashMap;
use std::ffi::OsString;
use std::fs;
use std::io;
use std::io::Write;
use std::path::Path;
use std::path::PathBuf;
use std::process::ChildStdin;
use std::rc::Rc;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::Ordering;

const SPECTRUM_DIR: &str = "spectrum";
const CLIP_SEPARATOR: char = '#';
const FULL_PERCENT: f64 = 100.0;
const MILLIS: f64 = 1000.0;
const LOG_STEPS: i64 = 10;

pub struct SpectrumRequest<'a> {
    pub files: &'a ExporterFiles,
    pub scratch: &'a Path,
    pub settings: &'a ExportSettings,
    pub tracks: &'a [ExporterTrack],
    pub range: RenderRange,
    pub cancel: &'a AtomicBool,
    pub log: &'a dyn Fn(&str),
}

struct Job<'a> {
    clip: &'a ExporterClip,
    style: &'a ExporterSpectrumStyle,
    shape: SpectrumShape,
    place: Placement,
}

struct Voice<'a> {
    clip: &'a ExporterClip,
    levels: Rc<SpectrumLevels>,
}

struct Reel {
    clip: ExporterClip,
    media: ResolvedMedia,
}

struct Canvas {
    width: u32,
    height: u32,
    fps: f64,
    start_frame: i64,
    frames: i64,
}

type LevelCache = HashMap<String, Rc<SpectrumLevels>>;

impl Voice<'_> {
    fn covers(&self, timeline_ms: f64) -> bool {
        let start = self.clip.start_ms as f64;
        start <= timeline_ms && timeline_ms < start + self.clip.duration_ms as f64
    }

    fn frame(&self, timeline_ms: f64) -> SpectrumFrame {
        let offset = (self.clip.in_ms - self.clip.start_ms) as f64;
        self.levels.at(timeline_ms + offset)
    }
}

impl SpectrumRequest<'_> {
    fn require_running(&self) -> Result<(), RunError> {
        if self.cancel.load(Ordering::SeqCst) {
            Err(RunError::Cancelled)
        } else {
            Ok(())
        }
    }

    fn job_of<'a>(&self, clip: &'a ExporterClip) -> Option<Job<'a>> {
        let shape = SpectrumShape::from_id(clip.media_id.strip_prefix(SPECTRUM_PREFIX)?)?;
        let visible = visible_tracks(self.tracks)
            .iter()
            .any(|track| track.id == clip.track_id);
        let place = self.range.place(clip).filter(|_| visible)?;
        Some(Job {
            clip,
            style: clip.spectrum.as_ref()?,
            shape,
            place,
        })
    }

    fn canvas_of(&self, job: &Job<'_>) -> Canvas {
        let frame = Frame::of(self.settings);
        let (width, height) = canvas_size(job.clip, job.shape, frame);
        let start_frame = frame_at(job.place.start_ms, frame.fps);
        let end_frame = frame_at(job.place.start_ms + job.place.duration_ms, frame.fps);
        Canvas {
            width,
            height,
            fps: frame.fps,
            start_frame,
            frames: end_frame - start_frame,
        }
    }

    fn levels_of(
        &self,
        media: &ResolvedMedia,
        cache: &mut LevelCache,
    ) -> Result<Rc<SpectrumLevels>, RunError> {
        if let Some(levels) = cache.get(&media.media.id) {
            return Ok(levels.clone());
        }
        self.require_running()?;
        let levels = match media.file.as_deref().filter(|_| !media.media.missing) {
            Some(file) => {
                (self.log)(&format!(
                    "reading the audio spectrum of {}",
                    media.media.name
                ));
                spectrum::resolve(self.files, file).map_err(RunError::Failed)?
            }
            None => SpectrumLevels::default(),
        };
        let levels = Rc::new(levels);
        cache.insert(media.media.id.clone(), levels.clone());
        Ok(levels)
    }

    fn voices_of<'a>(
        &self,
        job: &Job<'_>,
        timeline: &'a ExpandedTimeline,
        cache: &mut LevelCache,
    ) -> Result<Vec<Voice<'a>>, RunError> {
        let window = RenderRange {
            start_ms: job.clip.start_ms,
            end_ms: job.clip.start_ms + job.clip.duration_ms,
        };
        let mut voices = Vec::new();
        for clip in &timeline.clips {
            if clip.track_id != job.style.track_id || window.place(clip).is_none() {
                continue;
            }
            let Some(media) = timeline
                .media
                .get(&clip.media_id)
                .filter(|media| media.media.kind == ExporterMediaKind::Audio)
            else {
                continue;
            };
            voices.push(Voice {
                clip,
                levels: self.levels_of(media, cache)?,
            });
        }
        Ok(voices)
    }

    fn render(&self, job: &Job<'_>, voices: &[Voice<'_>]) -> Result<Option<Reel>, RunError> {
        let canvas = self.canvas_of(job);
        if canvas.frames <= 0 {
            return Ok(None);
        }
        let dir = self.scratch.join(SPECTRUM_DIR);
        fs::create_dir_all(&dir).map_err(io_failure)?;
        let colors = format!("{}.ppm", job.clip.id);
        fs::write(dir.join(&colors), gradient_picture(job.style, &canvas)).map_err(io_failure)?;
        let output = dir.join(format!("{}.mov", job.clip.id));
        let mut painter = SpectrumPainter::new(job.shape, canvas.width, canvas.height)
            .ok_or_else(|| RunError::Failed("the spectrum size is invalid".to_string()))?;
        let name = format!("audio spectrum {}", job.clip.id);
        (self.log)(&format!(
            "{name}: rendering {} frames at {}x{}",
            canvas.frames, canvas.width, canvas.height
        ));
        let log_every = (canvas.frames / LOG_STEPS).max(1);
        feed_ffmpeg(
            &encode_args(&canvas, &colors, &output),
            &dir,
            self.cancel,
            canvas.frames,
            &mut |index, stdin: &mut ChildStdin| {
                let elapsed = (canvas.start_frame + index) as f64 * MILLIS / canvas.fps;
                let frame = frame_levels(voices, self.range.start_ms as f64 + elapsed);
                stdin.write_all(painter.paint(&frame))?;
                if (index + 1) % log_every == 0 {
                    (self.log)(&format!("{name}: {} / {}", index + 1, canvas.frames));
                }
                Ok(())
            },
        )?;
        Ok(Some(self.reel_of(job, &canvas, output)))
    }

    fn reel_of(&self, job: &Job<'_>, canvas: &Canvas, file: PathBuf) -> Reel {
        let mut clip = job.clip.clone();
        clip.media_id = format!("{}{CLIP_SEPARATOR}{}", clip.media_id, clip.id);
        clip.start_ms = self.range.start_ms + job.place.start_ms;
        clip.in_ms = 0;
        clip.duration_ms = job.place.duration_ms;
        let mut media = ExporterMedia::new(
            clip.media_id.clone(),
            ExporterMediaKind::Video,
            ExporterMediaSource::Effect,
            job.shape.id().to_string(),
            job.shape.label().to_string(),
        );
        media.duration_ms = clip.duration_ms;
        media.width = Some(canvas.width);
        media.height = Some(canvas.height);
        Reel {
            clip,
            media: ResolvedMedia {
                media,
                file: Some(file),
                subtitles: None,
                shots: Vec::new(),
            },
        }
    }
}

pub fn render_spectrums(
    request: &SpectrumRequest<'_>,
    mut timeline: ExpandedTimeline,
) -> Result<ExpandedTimeline, RunError> {
    if is_audio_only(request.settings) {
        return Ok(timeline);
    }
    let mut cache = LevelCache::new();
    let mut reels = Vec::new();
    for (index, clip) in timeline.clips.iter().enumerate() {
        let Some(job) = request.job_of(clip) else {
            continue;
        };
        let voices = request.voices_of(&job, &timeline, &mut cache)?;
        if let Some(reel) = request.render(&job, &voices)? {
            reels.push((index, reel));
        }
    }
    for (index, reel) in reels {
        timeline
            .media
            .insert(reel.clip.media_id.clone(), reel.media);
        timeline.clips[index] = reel.clip;
    }
    Ok(timeline)
}

fn canvas_size(clip: &ExporterClip, shape: SpectrumShape, frame: Frame) -> (u32, u32) {
    let (_, _, scale) = clamped_transform(clip);
    let (frame_width, frame_height) = (f64::from(frame.width), f64::from(frame.height));
    let natural = shape.size();
    let natural = (f64::from(natural.0), f64::from(natural.1));
    let ratio = fit_ratio(clip.fit, (frame_width, frame_height), natural) * scale / FULL_PERCENT;
    let limit = (frame_width / natural.0).min(frame_height / natural.1);
    let ratio = ratio.min(limit);
    (even_size(natural.0 * ratio), even_size(natural.1 * ratio))
}

fn fit_ratio(fit: ExporterFit, frame: (f64, f64), media: (f64, f64)) -> f64 {
    let (horizontal, vertical) = (frame.0 / media.0, frame.1 / media.1);
    match fit {
        ExporterFit::Cover => horizontal.max(vertical),
        ExporterFit::Contain => horizontal.min(vertical),
    }
}

fn io_failure(error: io::Error) -> RunError {
    RunError::Failed(error.to_string())
}

fn frame_levels(voices: &[Voice<'_>], timeline_ms: f64) -> SpectrumFrame {
    voices
        .iter()
        .find(|voice| voice.covers(timeline_ms))
        .map_or_else(silent_frame, |voice| voice.frame(timeline_ms))
}

fn blend(from: u8, to: u8, progress: f64) -> u8 {
    (f64::from(from) + (f64::from(to) - f64::from(from)) * progress).round() as u8
}

fn gradient_picture(style: &ExporterSpectrumStyle, canvas: &Canvas) -> Vec<u8> {
    let from = parse_color(&style.color).unwrap_or_default();
    let to = parse_color(&style.accent).unwrap_or_default();
    let row: Vec<u8> = (0..canvas.width)
        .flat_map(|column| {
            let progress = (f64::from(column) + 0.5) / f64::from(canvas.width);
            [0, 1, 2].map(|channel| blend(from[channel], to[channel], progress))
        })
        .collect();
    let mut picture = format!("P6\n{} {}\n255\n", canvas.width, canvas.height).into_bytes();
    picture.extend(row.repeat(canvas.height as usize));
    picture
}

fn encode_args(canvas: &Canvas, colors: &str, output: &Path) -> Vec<OsString> {
    let size = format!("{}x{}", canvas.width, canvas.height);
    let fps = canvas.fps.to_string();
    let frames = canvas.frames.to_string();
    let mut args: Vec<OsString> = [
        "-v",
        "error",
        "-nostdin",
        "-y",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "gray",
        "-s",
        &size,
        "-framerate",
        &fps,
        "-i",
        "pipe:0",
        "-framerate",
        &fps,
        "-i",
        colors,
        "-filter_complex",
        "[1:v]format=rgba,loop=loop=-1:size=1:start=0,setpts=N[c];[c][0:v]alphamerge=shortest=1[v]",
        "-map",
        "[v]",
        "-frames:v",
        &frames,
        "-c:v",
        "png",
        "-pred",
        "up",
    ]
    .iter()
    .map(OsString::from)
    .collect();
    args.push(output.as_os_str().to_os_string());
    args
}
