use crate::features::postproduction::exporter::acceleration::encoder_name;
use crate::features::postproduction::exporter::acceleration::supports_hardware;
use crate::features::postproduction::exporter::exports::effective_audio_codec;
use crate::features::postproduction::exporter::exports::is_audio_only;
use crate::features::postproduction::exporter::models::ExportSettings;
use crate::features::postproduction::exporter::models::ExporterAudioCodec;
use crate::features::postproduction::exporter::models::ExporterBackend;
use crate::features::postproduction::exporter::models::ExporterClip;
use crate::features::postproduction::exporter::models::ExporterContainer;
use crate::features::postproduction::exporter::models::ExporterFit;
use crate::features::postproduction::exporter::models::ExporterMediaKind;
use crate::features::postproduction::exporter::models::ExporterMotion;
use crate::features::postproduction::exporter::models::ExporterRateMode;
use crate::features::postproduction::exporter::models::ExporterTrack;
use crate::features::postproduction::exporter::models::ExporterTransition;
use crate::features::postproduction::exporter::models::ExporterVideoCodec;
use crate::features::postproduction::exporter::models::NORMAL_SPEED;
use crate::features::postproduction::exporter::repeat::loops_natively;
use crate::features::postproduction::exporter::rules::clamped_transform;
use crate::features::postproduction::exporter::service::ResolvedMedia;
use crate::features::postproduction::exporter::timeline::Placement;
use crate::features::postproduction::exporter::timeline::RenderRange;
use crate::features::postproduction::exporter::timeline::audible_tracks;
use crate::features::postproduction::exporter::timeline::visible_tracks;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use std::collections::HashMap;
use std::ffi::OsString;
use std::path::Path;

const SAMPLE_RATE: u32 = 48_000;
const MIN_TEMPO: f64 = 0.5;
const QSV_PIXEL_FORMAT: &str = "nv12";
const ZOOM_DELTA: f64 = 0.15;
const TITLE_FADE_MS: i64 = 400;
const TITLE_FONT: &str = "C\\:/Windows/Fonts/arial.ttf";
const GLYPH_WIDTH: f64 = 0.55;
const TEXT_AREA: f64 = 0.86;
const MAIN_TITLE: &str = "title:main";
const LOWER_TITLE: &str = "title:lower";
const SCALE_EPSILON: f64 = 0.001;
const OFFSET_EPSILON: f64 = 0.01;
const EVEN: i64 = 2;
const FULL_PERCENT: f64 = 100.0;
const SPEED_EPSILON: f64 = 0.0001;
const NVENC_QUALITY_OFFSET: u32 = 5;
const QSV_QUALITY_OFFSET: u32 = 3;
const AMF_QUALITY_OFFSET: u32 = 4;
const MAX_QUANTIZER: u32 = 51;

#[derive(Clone, Copy)]
pub struct RenderInput<'a> {
    pub settings: &'a ExportSettings,
    pub tracks: &'a [ExporterTrack],
    pub clips: &'a [ExporterClip],
    pub media: &'a HashMap<String, ResolvedMedia>,
    pub range: RenderRange,
    pub backend: ExporterBackend,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TextFile {
    pub name: String,
    pub content: String,
}

#[derive(Debug, Clone)]
pub struct RenderPlan {
    pub inputs: Vec<OsString>,
    pub graph: String,
    pub texts: Vec<TextFile>,
    pub output_args: Vec<String>,
    pub duration_ms: i64,
}

impl RenderPlan {
    pub fn ffmpeg_args(&self, script: &Path, output: &Path) -> Vec<OsString> {
        let mut args = os_args(&[
            "-v",
            "error",
            "-nostdin",
            "-y",
            "-progress",
            "pipe:1",
            "-nostats",
        ]);
        args.extend(self.inputs.iter().cloned());
        args.push(OsString::from("-/filter_complex"));
        args.push(script.as_os_str().to_os_string());
        args.extend(self.output_args.iter().map(OsString::from));
        args.push(output.as_os_str().to_os_string());
        args
    }
}

#[derive(Clone, Copy)]
pub struct Frame {
    pub width: u32,
    pub height: u32,
    pub fps: f64,
}

impl Frame {
    pub fn of(settings: &ExportSettings) -> Self {
        Self {
            width: settings.width,
            height: settings.height,
            fps: settings.fps,
        }
    }
}

#[derive(Clone, Copy)]
struct Layout {
    width: u32,
    height: u32,
    left: i64,
    top: i64,
}

struct Shot<'a> {
    clip: &'a ExporterClip,
    kind: ExporterMediaKind,
    file: &'a Path,
    place: Placement,
    looping: bool,
    layout: Option<Layout>,
    start_frame: i64,
    frames: i64,
}

struct Source<'a> {
    kind: ExporterMediaKind,
    file: &'a Path,
    place: Placement,
    looping: bool,
    layout: Option<Layout>,
}

struct Title<'a> {
    clip: &'a ExporterClip,
    media_id: &'a str,
    place: Placement,
}

#[derive(Default)]
struct Graph {
    inputs: Vec<OsString>,
    count: usize,
    lines: Vec<String>,
    texts: Vec<TextFile>,
    labels: usize,
}

impl Graph {
    fn input(&mut self, args: Vec<OsString>) -> usize {
        self.inputs.extend(args);
        self.count += 1;
        self.count - 1
    }

    fn label(&mut self, prefix: &str) -> String {
        self.labels += 1;
        format!("{prefix}{}", self.labels)
    }

    fn line(&mut self, text: String) {
        self.lines.push(text);
    }
}

fn os_args(args: &[&str]) -> Vec<OsString> {
    args.iter().map(OsString::from).collect()
}

fn seconds(ms: i64) -> String {
    format!("{:.3}", ms as f64 / 1000.0)
}

pub fn frame_at(ms: i64, fps: f64) -> i64 {
    (ms as f64 * fps / 1000.0).round() as i64
}

fn media_of<'a>(input: &RenderInput<'a>, clip: &ExporterClip) -> AppResult<&'a ResolvedMedia> {
    input
        .media
        .get(&clip.media_id)
        .filter(|media| !media.media.missing)
        .ok_or_else(|| AppError::not_found(format!("media {} is not available", clip.media_id)))
}

fn media_file(media: &ResolvedMedia) -> AppResult<&Path> {
    media.file.as_deref().ok_or_else(|| {
        AppError::not_found(format!("media {} has no playable file", media.media.id))
    })
}

struct VideoVoice<'a> {
    file: &'a Path,
    place: Placement,
    looping: bool,
}

fn tempo_filters(speed: f64) -> Vec<String> {
    if (speed - NORMAL_SPEED).abs() < SPEED_EPSILON {
        return Vec::new();
    }
    if speed < MIN_TEMPO {
        return vec![
            format!("atempo={MIN_TEMPO}"),
            format!("atempo={:.4}", speed / MIN_TEMPO),
        ];
    }
    vec![format!("atempo={speed:.4}")]
}

fn push_video_voice(graph: &mut Graph, voice: &VideoVoice<'_>, volume: f64) -> String {
    let place = &voice.place;
    let mut args = Vec::new();
    if voice.looping {
        args.extend(os_args(&["-stream_loop", "-1"]));
    }
    if place.in_ms > 0 {
        args.extend(os_args(&["-ss", &seconds(place.in_ms)]));
    }
    args.extend(os_args(&["-t", &seconds(place.source_ms())]));
    args.push(OsString::from("-i"));
    args.push(voice.file.as_os_str().to_os_string());
    let index = graph.input(args);
    let label = graph.label("a");
    let mut filters = vec!["asetpts=PTS-STARTPTS".to_string()];
    filters.extend(tempo_filters(place.speed));
    filters.push(format!("atrim=duration={}", seconds(place.duration_ms)));
    filters.push(format!(
        "aformat=sample_rates={SAMPLE_RATE}:channel_layouts=stereo"
    ));
    filters.push(format!("volume={volume:.3}"));
    if place.start_ms > 0 {
        filters.push(format!("adelay={0}|{0}", place.start_ms));
    }
    graph.line(format!("[{index}:a]{}[{label}]", filters.join(",")));
    label
}

fn push_audio_clip(graph: &mut Graph, file: &Path, place: &Placement, volume: f64) -> String {
    let index = graph.input(vec![OsString::from("-i"), file.as_os_str().to_os_string()]);
    let label = graph.label("a");
    let delay = if place.start_ms > 0 {
        format!(",adelay={0}|{0}", place.start_ms)
    } else {
        String::new()
    };
    graph.line(format!(
        "[{index}:a]atrim=start={}:duration={},asetpts=PTS-STARTPTS,\
         aformat=sample_rates={SAMPLE_RATE}:channel_layouts=stereo,volume={volume:.3}{delay}[{label}]",
        seconds(place.in_ms),
        seconds(place.duration_ms)
    ));
    label
}

fn collect_audio(graph: &mut Graph, input: &RenderInput<'_>) -> AppResult<Vec<String>> {
    let audible = audible_tracks(input.tracks);
    let mut labels = Vec::new();
    for clip in input.clips {
        let volume = clip.volume / FULL_PERCENT;
        let Some(place) = input.range.place(clip) else {
            continue;
        };
        if !audible.contains(clip.track_id.as_str()) || volume <= 0.0 {
            continue;
        }
        let media = media_of(input, clip)?;
        match media.media.kind {
            ExporterMediaKind::Audio => {
                labels.push(push_audio_clip(graph, media_file(media)?, &place, volume));
            }
            ExporterMediaKind::Video if media.media.has_audio => {
                let voice = VideoVoice {
                    file: media_file(media)?,
                    place: loop_place(clip, media, place),
                    looping: loops_natively(clip, media),
                };
                labels.push(push_video_voice(graph, &voice, volume));
            }
            _ => {}
        }
    }
    Ok(labels)
}

fn add_audio(graph: &mut Graph, input: &RenderInput<'_>, required: bool) -> AppResult<()> {
    let labels = collect_audio(graph, input)?;
    let duration = seconds(input.range.duration_ms());
    if labels.is_empty() && required {
        return Err(AppError::invalid(
            "there is no audio to render in this range",
        ));
    }
    if labels.is_empty() {
        graph.line(format!(
            "anullsrc=r={SAMPLE_RATE}:cl=stereo:d={duration}[aout]"
        ));
        return Ok(());
    }
    let sources: String = labels.iter().map(|label| format!("[{label}]")).collect();
    let mix = if labels.len() > 1 {
        format!(
            "{sources}amix=inputs={}:normalize=0:dropout_transition=0,",
            labels.len()
        )
    } else {
        sources
    };
    graph.line(format!(
        "{mix}apad=whole_dur={duration},atrim=end={duration},\
         loudnorm=I={}:TP=-1.5:LRA=11,aresample={SAMPLE_RATE}[aout]",
        input.settings.loudness
    ));
    Ok(())
}

fn track_shots<'a>(
    input: &RenderInput<'a>,
    track_id: &str,
    frame: Frame,
) -> AppResult<Vec<Shot<'a>>> {
    let mut placed: Vec<(&'a ExporterClip, Placement)> = input
        .clips
        .iter()
        .filter(|clip| clip.track_id == track_id)
        .filter_map(|clip| input.range.place(clip).map(|place| (clip, place)))
        .collect();
    placed.sort_by_key(|(_, place)| place.start_ms);
    let mut shots = Vec::new();
    let mut cursor = 0;
    for (clip, place) in placed {
        let Some(source) = shot_source(input, clip, place, frame)? else {
            continue;
        };
        let start_frame = frame_at(place.start_ms, frame.fps).max(cursor);
        let end_frame = frame_at(place.start_ms + place.duration_ms, frame.fps);
        if end_frame <= start_frame {
            continue;
        }
        cursor = end_frame;
        shots.push(Shot {
            clip,
            kind: source.kind,
            file: source.file,
            place: source.place,
            looping: source.looping,
            layout: source.layout,
            start_frame,
            frames: end_frame - start_frame,
        });
    }
    Ok(shots)
}

fn shot_source<'a>(
    input: &RenderInput<'a>,
    clip: &ExporterClip,
    place: Placement,
    frame: Frame,
) -> AppResult<Option<Source<'a>>> {
    let media = media_of(input, clip)?;
    let kind = media.media.kind;
    match kind {
        ExporterMediaKind::Image | ExporterMediaKind::Video => Ok(Some(Source {
            kind,
            file: media_file(media)?,
            place: loop_place(clip, media, place),
            looping: loops_natively(clip, media),
            layout: layout_of(clip, frame),
        })),
        ExporterMediaKind::Audio | ExporterMediaKind::Title | ExporterMediaKind::Spectrum => {
            Ok(None)
        }
    }
}

fn loop_place(clip: &ExporterClip, media: &ResolvedMedia, place: Placement) -> Placement {
    if !loops_natively(clip, media) {
        return place;
    }
    Placement {
        in_ms: place.in_ms % media.media.duration_ms,
        ..place
    }
}

pub fn even_size(value: f64) -> u32 {
    ((value / 2.0).round() as u32 * 2).max(2)
}

fn even_position(value: f64) -> i64 {
    (value / 2.0).round() as i64 * EVEN
}

fn layout_of(clip: &ExporterClip, frame: Frame) -> Option<Layout> {
    let (x, y, scale) = clamped_transform(clip);
    let factor = scale / FULL_PERCENT;
    let plain = clip.fit == ExporterFit::Cover
        && x.abs() < OFFSET_EPSILON
        && y.abs() < OFFSET_EPSILON
        && (factor - 1.0).abs() < SCALE_EPSILON;
    if plain {
        return None;
    }
    let (frame_width, frame_height) = (f64::from(frame.width), f64::from(frame.height));
    let width = even_size(frame_width * factor);
    let height = even_size(frame_height * factor);
    let centre_x = frame_width / 2.0 + x / FULL_PERCENT * frame_width;
    let centre_y = frame_height / 2.0 + y / FULL_PERCENT * frame_height;
    Some(Layout {
        width,
        height,
        left: even_position(centre_x - f64::from(width) / 2.0),
        top: even_position(centre_y - f64::from(height) / 2.0),
    })
}

impl Layout {
    fn visible(&self, frame: Frame) -> (i64, i64, i64, i64) {
        let from_x = (-self.left).max(0);
        let from_y = (-self.top).max(0);
        let to_x = (i64::from(self.width)).min(i64::from(frame.width) - self.left);
        let to_y = (i64::from(self.height)).min(i64::from(frame.height) - self.top);
        (
            from_x,
            from_y,
            (to_x - from_x).max(EVEN),
            (to_y - from_y).max(EVEN),
        )
    }

    fn crop_filter(&self, frame: Frame) -> Option<String> {
        let (from_x, from_y, width, height) = self.visible(frame);
        let trimmed = width < i64::from(self.width) || height < i64::from(self.height);
        trimmed.then(|| format!("crop={width}:{height}:{from_x}:{from_y}"))
    }

    fn origin(&self) -> (i64, i64) {
        (self.left.max(0), self.top.max(0))
    }
}

fn box_size(layout: Option<&Layout>, frame: Frame) -> (u32, u32) {
    layout.map_or((frame.width, frame.height), |layout| {
        (layout.width, layout.height)
    })
}

fn canvas_filter(fit: ExporterFit, width: u32, height: u32) -> String {
    match fit {
        ExporterFit::Cover => format!(
            "format=yuva420p,scale={width}:{height}:force_original_aspect_ratio=increase:\
             force_divisible_by=2,crop={width}:{height},setsar=1"
        ),
        ExporterFit::Contain => format!(
            "format=yuva420p,scale={width}:{height}:force_original_aspect_ratio=decrease:\
             force_divisible_by=2,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=black@0,setsar=1"
        ),
    }
}

fn box_filters(shot: &Shot<'_>, frame: Frame) -> Vec<String> {
    let (width, height) = box_size(shot.layout.as_ref(), frame);
    vec![canvas_filter(shot.clip.fit, width, height)]
}

fn visible_filter(shot: &Shot<'_>, frame: Frame) -> Option<String> {
    shot.layout.as_ref()?.crop_filter(frame)
}

fn motion_window(motion: ExporterMotion, frames: i64) -> (String, String, String) {
    let zoom = match motion {
        ExporterMotion::ZoomIn | ExporterMotion::None => format!("(1+{ZOOM_DELTA}*in/{frames})"),
        ExporterMotion::ZoomOut => format!("(1+{ZOOM_DELTA}*(1-in/{frames}))"),
        ExporterMotion::PanLeft | ExporterMotion::PanRight => format!("{:.4}", 1.0 + ZOOM_DELTA),
    };
    let left = match motion {
        ExporterMotion::PanLeft => format!("(W-W/{zoom})*(1-in/{frames})"),
        ExporterMotion::PanRight => format!("(W-W/{zoom})*in/{frames}"),
        ExporterMotion::ZoomIn | ExporterMotion::ZoomOut | ExporterMotion::None => {
            format!("(W-W/{zoom})/2")
        }
    };
    let top = format!("(H-H/{zoom})/2");
    (zoom, left, top)
}

fn perspective_filter(motion: ExporterMotion, frames: i64) -> String {
    let (zoom, left, top) = motion_window(motion, frames);
    let right = format!("{left}+W/{zoom}");
    let bottom = format!("{top}+H/{zoom}");
    format!(
        "perspective=x0='{left}':y0='{top}':x1='{right}':y1='{top}':\
         x2='{left}':y2='{bottom}':x3='{right}':y3='{bottom}':interpolation=cubic:eval=frame"
    )
}

fn still_filters(frames: i64, frame: Frame) -> Vec<String> {
    vec![
        format!("loop=loop={frames}:size=1:start=0"),
        format!("setpts=N/({}*TB)", frame.fps),
        format!("fps={}", frame.fps),
    ]
}

fn image_filters(shot: &Shot<'_>, frame: Frame) -> Vec<String> {
    let mut filters = box_filters(shot, frame);
    if shot.clip.motion == ExporterMotion::None {
        filters.extend(visible_filter(shot, frame));
        filters.extend(still_filters(shot.frames, frame));
        return filters;
    }
    filters.extend(still_filters(shot.frames, frame));
    filters.push(perspective_filter(shot.clip.motion, shot.frames));
    filters.extend(visible_filter(shot, frame));
    filters
}

fn retime_filter(speed: f64) -> String {
    if (speed - NORMAL_SPEED).abs() < SPEED_EPSILON {
        "setpts=PTS-STARTPTS".to_string()
    } else {
        format!("setpts=(PTS-STARTPTS)/{speed:.4}")
    }
}

fn video_filters(shot: &Shot<'_>, frame: Frame) -> Vec<String> {
    let mut filters = vec![
        retime_filter(shot.place.speed),
        format!("fps={}", frame.fps),
    ];
    filters.extend(box_filters(shot, frame));
    filters.extend(visible_filter(shot, frame));
    filters.push("tpad=stop=-1:stop_mode=clone".to_string());
    filters
}

fn finishing_filters(shot: &Shot<'_>) -> Vec<String> {
    let clip = shot.clip;
    let mut filters = vec!["format=yuva420p".to_string()];
    let transition_ms = clip.transition_ms.min(shot.place.duration_ms);
    if clip.transition != ExporterTransition::Cut && transition_ms > 0 {
        filters.push(format!(
            "fade=t=in:st=0:d={}:alpha=1",
            seconds(transition_ms)
        ));
    }
    if clip.opacity < FULL_PERCENT {
        filters.push(format!(
            "colorchannelmixer=aa={:.3}",
            (clip.opacity / FULL_PERCENT).max(0.0)
        ));
        filters.push("format=yuva420p".to_string());
    }
    filters.push(format!("trim=end_frame={}", shot.frames));
    filters.push("setpts=PTS-STARTPTS".to_string());
    filters
}

fn shot_input_args(shot: &Shot<'_>) -> Vec<OsString> {
    let mut args = Vec::new();
    if shot.kind == ExporterMediaKind::Video {
        if shot.looping {
            args.extend(os_args(&["-stream_loop", "-1"]));
        }
        if shot.place.in_ms > 0 {
            args.extend(os_args(&["-ss", &seconds(shot.place.in_ms)]));
        }
        args.extend(os_args(&["-t", &seconds(shot.place.source_ms())]));
    }
    args.push(OsString::from("-i"));
    args.push(shot.file.as_os_str().to_os_string());
    args
}

fn transparent_source(frame: Frame, frames: i64) -> String {
    let duration = (frames as f64 + 0.5) / frame.fps;
    format!(
        "color=c=black@0:s={}x{}:r={}:d={duration:.4},format=yuva420p",
        frame.width, frame.height, frame.fps
    )
}

fn place_shot(
    graph: &mut Graph,
    shot: &Shot<'_>,
    frame: Frame,
    layout: &Layout,
    picture: &str,
) -> String {
    let canvas = graph.label("k");
    graph.line(format!(
        "{}[{canvas}]",
        transparent_source(frame, shot.frames)
    ));
    let (x, y) = layout.origin();
    let label = graph.label("s");
    graph.line(format!(
        "[{canvas}][{picture}]overlay=x={x}:y={y}:eof_action=pass:format=auto,\
         trim=end_frame={},setpts=PTS-STARTPTS[{label}]",
        shot.frames
    ));
    label
}

fn add_shot(graph: &mut Graph, shot: &Shot<'_>, frame: Frame) -> String {
    let index = graph.input(shot_input_args(shot));
    let mut filters = if shot.kind == ExporterMediaKind::Image {
        image_filters(shot, frame)
    } else {
        video_filters(shot, frame)
    };
    filters.extend(finishing_filters(shot));
    let label = graph.label("s");
    graph.line(format!("[{index}:v]{}[{label}]", filters.join(",")));
    match &shot.layout {
        Some(layout) => place_shot(graph, shot, frame, layout, &label),
        None => label,
    }
}

fn add_gap(graph: &mut Graph, frames: i64, frame: Frame) -> String {
    let label = graph.label("g");
    graph.line(format!(
        "{},trim=end_frame={frames},setpts=PTS-STARTPTS[{label}]",
        transparent_source(frame, frames)
    ));
    label
}

fn add_track(graph: &mut Graph, shots: &[Shot<'_>], frame: Frame) -> String {
    let mut segments = Vec::new();
    let mut cursor = 0;
    for shot in shots {
        if shot.start_frame > cursor {
            segments.push(add_gap(graph, shot.start_frame - cursor, frame));
        }
        segments.push(add_shot(graph, shot, frame));
        cursor = shot.start_frame + shot.frames;
    }
    if segments.len() == 1 {
        return segments.remove(0);
    }
    let label = graph.label("t");
    let sources: String = segments
        .iter()
        .map(|segment| format!("[{segment}]"))
        .collect();
    graph.line(format!(
        "{sources}concat=n={}:v=1:a=0[{label}]",
        segments.len()
    ));
    label
}

fn wrap_text(text: &str, limit: usize) -> String {
    let mut lines: Vec<String> = Vec::new();
    for paragraph in text.lines() {
        let mut current = String::new();
        for word in paragraph.split_whitespace() {
            let joined = current.chars().count() + 1 + word.chars().count();
            if !current.is_empty() && joined > limit {
                lines.push(std::mem::take(&mut current));
            }
            if !current.is_empty() {
                current.push(' ');
            }
            current.push_str(word);
        }
        lines.push(current);
    }
    lines.join("\n")
}

fn title_clips<'a>(input: &RenderInput<'a>, track: &ExporterTrack) -> AppResult<Vec<Title<'a>>> {
    let mut titles = Vec::new();
    for clip in input.clips.iter().filter(|clip| clip.track_id == track.id) {
        let media = media_of(input, clip)?;
        let place = input.range.place(clip);
        if let (ExporterMediaKind::Title, Some(place), false) =
            (media.media.kind, place, clip.text.trim().is_empty())
        {
            titles.push(Title {
                clip,
                media_id: &media.media.id,
                place,
            });
        }
    }
    Ok(titles)
}

fn title_alpha(place: &Placement, transition: ExporterTransition) -> String {
    if transition == ExporterTransition::Cut {
        return "1".to_string();
    }
    let fade = TITLE_FADE_MS.min(place.duration_ms / 2).max(1);
    let (start, end) = (
        seconds(place.start_ms),
        seconds(place.start_ms + place.duration_ms),
    );
    let span = seconds(fade);
    format!("if(lt(t,{start}+{span}),(t-{start})/{span},if(gt(t,{end}-{span}),({end}-t)/{span},1))")
}

fn title_filter(graph: &mut Graph, title: &Title<'_>, frame: Frame) -> String {
    let height = f64::from(frame.height);
    let (ratio, x, y, boxed) = match title.media_id {
        MAIN_TITLE => (0.075, "(w-text_w)/2", "(h-text_h)/2", false),
        LOWER_TITLE => (0.042, "w*0.06", "h*0.86-text_h", true),
        _ => (0.045, "(w-text_w)/2", "(h-text_h)/2", false),
    };
    let size = (height * ratio).round();
    let limit = (f64::from(frame.width) * TEXT_AREA / (size * GLYPH_WIDTH)).floor() as usize;
    let name = format!("title{}.txt", graph.texts.len() + 1);
    graph.texts.push(TextFile {
        name: name.clone(),
        content: wrap_text(title.clip.text.trim(), limit.max(8)),
    });
    let align = if boxed { "left" } else { "center" };
    let backdrop = if boxed {
        format!(
            ":box=1:boxcolor=black@0.5:boxborderw={}",
            (size * 0.3).round()
        )
    } else {
        String::new()
    };
    let place = &title.place;
    format!(
        "drawtext=fontfile='{TITLE_FONT}':textfile={name}:expansion=none:fontsize={size}:\
         fontcolor=white:x='{x}':y='{y}':text_align={align}:shadowcolor=black@0.6:shadowx=2:\
         shadowy=2{backdrop}:alpha='{}':enable='between(t,{},{})'",
        title_alpha(place, title.clip.transition),
        seconds(place.start_ms),
        seconds(place.start_ms + place.duration_ms)
    )
}

fn layer_track(
    graph: &mut Graph,
    input: &RenderInput<'_>,
    track: &ExporterTrack,
    frame: Frame,
    below: String,
) -> AppResult<String> {
    let mut current = below;
    let shots = track_shots(input, &track.id, frame)?;
    if !shots.is_empty() {
        let stream = add_track(graph, &shots, frame);
        let next = graph.label("o");
        graph.line(format!(
            "[{current}][{stream}]overlay=eof_action=pass:format=auto[{next}]"
        ));
        current = next;
    }
    let titles: Vec<String> = title_clips(input, track)?
        .iter()
        .map(|title| title_filter(graph, title, frame))
        .collect();
    if titles.is_empty() {
        return Ok(current);
    }
    let next = graph.label("o");
    graph.line(format!("[{current}]{}[{next}]", titles.join(",")));
    Ok(next)
}

fn add_video(graph: &mut Graph, input: &RenderInput<'_>, frame: Frame) -> AppResult<()> {
    graph.line(format!(
        "color=c=black:s={}x{}:r={}:d={},format=yuv420p[bg]",
        frame.width,
        frame.height,
        frame.fps,
        seconds(input.range.duration_ms())
    ));
    let mut current = "bg".to_string();
    for track in visible_tracks(input.tracks) {
        current = layer_track(graph, input, track, frame, current)?;
    }
    let finishing =
        feed_format(input.settings, input.backend).unwrap_or_else(|| "null".to_string());
    graph.line(format!("[{current}]{finishing}[vout]"));
    Ok(())
}

fn strings(items: &[&str]) -> Vec<String> {
    items.iter().map(ToString::to_string).collect()
}

fn vbr_args(kbps: u32, buffered: bool) -> Vec<String> {
    let peak = kbps + kbps / 2;
    let mut args = strings(&["-b:v", &format!("{kbps}k"), "-maxrate", &format!("{peak}k")]);
    if buffered {
        args.extend(strings(&["-bufsize", &format!("{}k", kbps * 2)]));
    }
    args
}

fn software_args(settings: &ExportSettings) -> Vec<String> {
    let quality = match settings.rate_mode {
        ExporterRateMode::Crf => strings(&["-crf", &settings.crf.to_string()]),
        ExporterRateMode::Vbr => strings(&["-b:v", &format!("{}k", settings.bitrate_kbps)]),
    };
    let codec = settings.video_codec;
    let name = encoder_name(ExporterBackend::Cpu, codec).unwrap_or("libx264");
    let mut args = strings(&["-c:v", name]);
    match codec {
        ExporterVideoCodec::Prores => args.extend(strings(&[
            "-profile:v",
            "2",
            "-vendor",
            "apl0",
            "-pix_fmt",
            "yuv422p10le",
        ])),
        ExporterVideoCodec::Vp9 => {
            args.extend(strings(&["-row-mt", "1", "-pix_fmt", "yuv420p"]));
            if settings.rate_mode == ExporterRateMode::Crf {
                args.extend(strings(&["-b:v", "0"]));
            }
            args.extend(quality);
        }
        _ => {
            args.extend(strings(&["-preset", "medium", "-pix_fmt", "yuv420p"]));
            args.extend(quality);
        }
    }
    args
}

fn hardware_quality(crf: u32, offset: u32) -> String {
    (crf + offset).min(MAX_QUANTIZER).to_string()
}

fn nvenc_rate_args(settings: &ExportSettings) -> Vec<String> {
    let quality = hardware_quality(settings.crf, NVENC_QUALITY_OFFSET);
    match settings.rate_mode {
        ExporterRateMode::Crf => strings(&["-cq", &quality, "-b:v", "0"]),
        ExporterRateMode::Vbr => vbr_args(settings.bitrate_kbps, true),
    }
}

fn qsv_rate_args(settings: &ExportSettings) -> Vec<String> {
    match settings.rate_mode {
        ExporterRateMode::Crf => strings(&[
            "-global_quality",
            &hardware_quality(settings.crf, QSV_QUALITY_OFFSET),
        ]),
        ExporterRateMode::Vbr => vbr_args(settings.bitrate_kbps, false),
    }
}

fn amf_rate_args(settings: &ExportSettings) -> Vec<String> {
    let crf = hardware_quality(settings.crf, AMF_QUALITY_OFFSET);
    match settings.rate_mode {
        ExporterRateMode::Crf => {
            strings(&["-rc", "cqp", "-qp_i", &crf, "-qp_p", &crf, "-qp_b", &crf])
        }
        ExporterRateMode::Vbr => {
            let mut args = strings(&["-rc", "vbr_peak"]);
            args.extend(vbr_args(settings.bitrate_kbps, false));
            args
        }
    }
}

fn hardware_args(settings: &ExportSettings, backend: ExporterBackend) -> Vec<String> {
    let name = encoder_name(backend, settings.video_codec).unwrap_or("libx264");
    let mut args = strings(&["-c:v", name]);
    let (tuning, pixel_format, rate) = match backend {
        ExporterBackend::Nvenc => (
            strings(&["-preset", "p5", "-tune", "hq", "-rc", "vbr"]),
            "yuv420p",
            nvenc_rate_args(settings),
        ),
        ExporterBackend::Qsv => (
            strings(&["-preset", "medium"]),
            QSV_PIXEL_FORMAT,
            qsv_rate_args(settings),
        ),
        _ => (
            strings(&["-quality", "balanced"]),
            "yuv420p",
            amf_rate_args(settings),
        ),
    };
    args.extend(tuning);
    args.extend(strings(&["-pix_fmt", pixel_format]));
    args.extend(rate);
    args
}

fn encoder_args(settings: &ExportSettings, backend: ExporterBackend) -> Vec<String> {
    if backend == ExporterBackend::Cpu || !supports_hardware(settings.video_codec) {
        software_args(settings)
    } else {
        hardware_args(settings, backend)
    }
}

fn feed_format(settings: &ExportSettings, backend: ExporterBackend) -> Option<String> {
    if backend == ExporterBackend::Cpu || !supports_hardware(settings.video_codec) {
        return None;
    }
    let format = if backend == ExporterBackend::Qsv {
        QSV_PIXEL_FORMAT
    } else {
        "yuv420p"
    };
    Some(format!("format={format}"))
}

fn video_codec_args(settings: &ExportSettings, backend: ExporterBackend) -> Vec<String> {
    let mut args = encoder_args(settings, backend);
    if settings.video_codec == ExporterVideoCodec::H265
        && settings.container == ExporterContainer::Mp4
    {
        args.extend(strings(&["-tag:v", "hvc1"]));
    }
    let size = format!("{}x{}", settings.width, settings.height);
    args.extend(strings(&["-r", &settings.fps.to_string(), "-s", &size]));
    args
}

fn audio_codec_args(settings: &ExportSettings) -> Vec<String> {
    let bitrate = format!("{}k", settings.audio_kbps.max(1));
    let mut args = match effective_audio_codec(settings) {
        ExporterAudioCodec::Aac => strings(&["-c:a", "aac", "-b:a", &bitrate]),
        ExporterAudioCodec::Opus => strings(&["-c:a", "libopus", "-b:a", &bitrate]),
        ExporterAudioCodec::Mp3 => strings(&["-c:a", "libmp3lame", "-b:a", &bitrate]),
        ExporterAudioCodec::Pcm => strings(&["-c:a", "pcm_s24le"]),
    };
    args.extend(strings(&["-ar", &SAMPLE_RATE.to_string(), "-ac", "2"]));
    args
}

fn output_args(settings: &ExportSettings, backend: ExporterBackend, video: bool) -> Vec<String> {
    let mut args = Vec::new();
    if video {
        args.extend(strings(&["-map", "[vout]"]));
    }
    args.extend(strings(&["-map", "[aout]"]));
    if video {
        args.extend(video_codec_args(settings, backend));
    }
    args.extend(audio_codec_args(settings));
    let fast_start = matches!(
        settings.container,
        ExporterContainer::Mp4 | ExporterContainer::M4a
    );
    if fast_start {
        args.extend(strings(&["-movflags", "+faststart"]));
    }
    args
}

pub fn build_render(input: &RenderInput<'_>) -> AppResult<RenderPlan> {
    let settings = input.settings;
    let duration_ms = input.range.duration_ms();
    if duration_ms <= 0 {
        return Err(AppError::invalid(
            "there is nothing to render in this range",
        ));
    }
    let video = !is_audio_only(settings);
    let frame = Frame::of(settings);
    let mut graph = Graph::default();
    add_audio(&mut graph, input, !video)?;
    if video {
        add_video(&mut graph, input, frame)?;
    }
    Ok(RenderPlan {
        inputs: graph.inputs,
        graph: graph.lines.join(";\n"),
        texts: graph.texts,
        output_args: output_args(settings, input.backend, video),
        duration_ms,
    })
}
