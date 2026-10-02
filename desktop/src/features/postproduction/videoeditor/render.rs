use crate::features::postproduction::videoeditor::acceleration::encoder_name;
use crate::features::postproduction::videoeditor::acceleration::supports_hardware;
use crate::features::postproduction::videoeditor::exports::effective_audio_codec;
use crate::features::postproduction::videoeditor::exports::is_audio_only;
use crate::features::postproduction::videoeditor::models::EncoderAudioCodec;
use crate::features::postproduction::videoeditor::models::EncoderBackend;
use crate::features::postproduction::videoeditor::models::EncoderClip;
use crate::features::postproduction::videoeditor::models::EncoderContainer;
use crate::features::postproduction::videoeditor::models::EncoderExportSettings;
use crate::features::postproduction::videoeditor::models::EncoderFit;
use crate::features::postproduction::videoeditor::models::EncoderMediaKind;
use crate::features::postproduction::videoeditor::models::EncoderMotion;
use crate::features::postproduction::videoeditor::models::EncoderRateMode;
use crate::features::postproduction::videoeditor::models::EncoderTrack;
use crate::features::postproduction::videoeditor::models::EncoderTransition;
use crate::features::postproduction::videoeditor::models::EncoderVideoCodec;
use crate::features::postproduction::videoeditor::rules::clamped_transform;
use crate::features::postproduction::videoeditor::service::ResolvedMedia;
use crate::features::postproduction::videoeditor::spectrum_draw::Region;
use crate::features::postproduction::videoeditor::spectrum_export::SpectrumRender;
use crate::features::postproduction::videoeditor::timeline::Placement;
use crate::features::postproduction::videoeditor::timeline::RenderRange;
use crate::features::postproduction::videoeditor::timeline::audible_tracks;
use crate::features::postproduction::videoeditor::timeline::visible_tracks;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use std::collections::HashMap;
use std::ffi::OsString;
use std::path::Path;

pub const BURN_FILE: &str = "burn.srt";

const SAMPLE_RATE: u32 = 48_000;
const QSV_PIXEL_FORMAT: &str = "nv12";
const ZOOM_DELTA: f64 = 0.15;
const CANVAS_OVERSAMPLE: u32 = 2;
const TITLE_FADE_MS: i64 = 400;
const TITLE_FONT: &str = "C\\:/Windows/Fonts/arial.ttf";
const FONTS_DIR: &str = "C\\:/Windows/Fonts";
const GLYPH_WIDTH: f64 = 0.55;
const TEXT_AREA: f64 = 0.86;
const MAIN_TITLE: &str = "title:main";
const LOWER_TITLE: &str = "title:lower";
const SCRIPT_HEIGHT: f64 = 288.0;
const SUBTITLE_SIZE: f64 = 0.045;
const SUBTITLE_MARGIN: f64 = 0.05;
const SCALE_EPSILON: f64 = 0.001;
const OFFSET_EPSILON: f64 = 0.01;
const EVEN: i64 = 2;
const FULL_PERCENT: f64 = 100.0;
const NVENC_QUALITY_OFFSET: u32 = 5;
const QSV_QUALITY_OFFSET: u32 = 3;
const AMF_QUALITY_OFFSET: u32 = 4;
const MAX_QUANTIZER: u32 = 51;

#[derive(Clone, Copy)]
pub struct RenderInput<'a> {
    pub settings: &'a EncoderExportSettings,
    pub tracks: &'a [EncoderTrack],
    pub clips: &'a [EncoderClip],
    pub media: &'a HashMap<String, ResolvedMedia>,
    pub range: RenderRange,
    pub burn_subtitles: bool,
    pub backend: EncoderBackend,
    pub spectra: &'a HashMap<String, SpectrumRender>,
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
struct Frame {
    width: u32,
    height: u32,
    fps: f64,
}

#[derive(Clone, Copy)]
struct Layout {
    width: u32,
    height: u32,
    left: i64,
    top: i64,
}

struct Shot<'a> {
    clip: &'a EncoderClip,
    kind: EncoderMediaKind,
    file: &'a Path,
    place: Placement,
    layout: Option<Layout>,
    start_frame: i64,
    frames: i64,
}

struct Source<'a> {
    kind: EncoderMediaKind,
    file: &'a Path,
    place: Placement,
    layout: Option<Layout>,
}

struct Title<'a> {
    clip: &'a EncoderClip,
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

fn frame_at(ms: i64, fps: f64) -> i64 {
    (ms as f64 * fps / 1000.0).round() as i64
}

fn media_of<'a>(input: &RenderInput<'a>, clip: &EncoderClip) -> AppResult<&'a ResolvedMedia> {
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
        if media.media.kind == EncoderMediaKind::Audio {
            labels.push(push_audio_clip(graph, media_file(media)?, &place, volume));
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
    let mut placed: Vec<(&'a EncoderClip, Placement)> = input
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
            layout: source.layout,
            start_frame,
            frames: end_frame - start_frame,
        });
    }
    Ok(shots)
}

fn shot_source<'a>(
    input: &RenderInput<'a>,
    clip: &EncoderClip,
    place: Placement,
    frame: Frame,
) -> AppResult<Option<Source<'a>>> {
    let media = media_of(input, clip)?;
    let kind = media.media.kind;
    match kind {
        EncoderMediaKind::Image | EncoderMediaKind::Video => Ok(Some(Source {
            kind,
            file: media_file(media)?,
            place,
            layout: layout_of(clip, frame),
        })),
        EncoderMediaKind::Spectrum => Ok(input
            .spectra
            .get(&clip.id)
            .map(|render| spectrum_source(render, place))),
        EncoderMediaKind::Audio | EncoderMediaKind::Title => Ok(None),
    }
}

fn spectrum_source(render: &SpectrumRender, place: Placement) -> Source<'_> {
    Source {
        kind: EncoderMediaKind::Video,
        file: &render.file,
        place: Placement { in_ms: 0, ..place },
        layout: Some(region_layout(render.region)),
    }
}

fn region_layout(region: Region) -> Layout {
    Layout {
        width: region.width,
        height: region.height,
        left: i64::from(region.left),
        top: i64::from(region.top),
    }
}

fn even_size(value: f64) -> u32 {
    ((value / 2.0).round() as u32 * 2).max(2)
}

fn even_position(value: f64) -> i64 {
    (value / 2.0).round() as i64 * EVEN
}

fn layout_of(clip: &EncoderClip, frame: Frame) -> Option<Layout> {
    let (x, y, scale) = clamped_transform(clip);
    let factor = scale / FULL_PERCENT;
    let plain = clip.fit == EncoderFit::Cover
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

fn canvas_filter(fit: EncoderFit, width: u32, height: u32) -> String {
    match fit {
        EncoderFit::Cover => format!(
            "format=yuva420p,scale={width}:{height}:force_original_aspect_ratio=increase:\
             force_divisible_by=2,crop={width}:{height},setsar=1"
        ),
        EncoderFit::Contain => format!(
            "format=yuva420p,scale={width}:{height}:force_original_aspect_ratio=decrease:\
             force_divisible_by=2,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=black@0,setsar=1"
        ),
    }
}

fn box_filters(shot: &Shot<'_>, frame: Frame, factor: u32) -> Vec<String> {
    let (width, height) = box_size(shot.layout.as_ref(), frame);
    vec![canvas_filter(
        shot.clip.fit,
        width * factor,
        height * factor,
    )]
}

fn visible_filter(shot: &Shot<'_>, frame: Frame) -> Option<String> {
    shot.layout.as_ref()?.crop_filter(frame)
}

fn motion_expressions(motion: EncoderMotion, frames: i64) -> (String, String, String) {
    let zoomed = 1.0 + ZOOM_DELTA;
    let centre_x = "iw/2-iw/zoom/2".to_string();
    let centre_y = "ih/2-ih/zoom/2".to_string();
    match motion {
        EncoderMotion::ZoomIn | EncoderMotion::None => {
            (format!("1+{ZOOM_DELTA}*on/{frames}"), centre_x, centre_y)
        }
        EncoderMotion::ZoomOut => (
            format!("1+{ZOOM_DELTA}*(1-on/{frames})"),
            centre_x,
            centre_y,
        ),
        EncoderMotion::PanLeft => (
            format!("{zoomed:.4}"),
            format!("(iw-iw/zoom)*(1-on/{frames})"),
            centre_y,
        ),
        EncoderMotion::PanRight => (
            format!("{zoomed:.4}"),
            format!("(iw-iw/zoom)*on/{frames}"),
            centre_y,
        ),
    }
}

fn image_filters(shot: &Shot<'_>, frame: Frame) -> Vec<String> {
    let clip = shot.clip;
    if clip.motion == EncoderMotion::None {
        let mut filters = box_filters(shot, frame, 1);
        filters.extend(visible_filter(shot, frame));
        filters.push(format!("loop=loop={}:size=1:start=0", shot.frames));
        filters.push(format!("setpts=N/({}*TB)", frame.fps));
        filters.push(format!("fps={}", frame.fps));
        return filters;
    }
    let (width, height) = box_size(shot.layout.as_ref(), frame);
    let (zoom, x, y) = motion_expressions(clip.motion, shot.frames);
    let mut filters = box_filters(shot, frame, CANVAS_OVERSAMPLE);
    filters.push(format!(
        "zoompan=z='{zoom}':x='{x}':y='{y}':d={}:s={width}x{height}:fps={}",
        shot.frames, frame.fps
    ));
    filters.extend(visible_filter(shot, frame));
    filters
}

fn video_filters(shot: &Shot<'_>, frame: Frame) -> Vec<String> {
    let mut filters = vec![
        "setpts=PTS-STARTPTS".to_string(),
        format!("fps={}", frame.fps),
    ];
    filters.extend(box_filters(shot, frame, 1));
    filters.extend(visible_filter(shot, frame));
    filters.push("tpad=stop=-1:stop_mode=clone".to_string());
    filters
}

fn finishing_filters(shot: &Shot<'_>) -> Vec<String> {
    let clip = shot.clip;
    let mut filters = vec!["format=yuva420p".to_string()];
    let transition_ms = clip.transition_ms.min(shot.place.duration_ms);
    if clip.transition != EncoderTransition::Cut && transition_ms > 0 {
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
    if shot.kind == EncoderMediaKind::Video {
        if shot.place.in_ms > 0 {
            args.extend(os_args(&["-ss", &seconds(shot.place.in_ms)]));
        }
        args.extend(os_args(&["-t", &seconds(shot.place.duration_ms)]));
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
    let mut filters = if shot.kind == EncoderMediaKind::Image {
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

fn title_clips<'a>(input: &RenderInput<'a>, track: &EncoderTrack) -> AppResult<Vec<Title<'a>>> {
    let mut titles = Vec::new();
    for clip in input.clips.iter().filter(|clip| clip.track_id == track.id) {
        let media = media_of(input, clip)?;
        let place = input.range.place(clip);
        if let (EncoderMediaKind::Title, Some(place), false) =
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

fn title_alpha(place: &Placement, transition: EncoderTransition) -> String {
    if transition == EncoderTransition::Cut {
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

fn burn_filter() -> String {
    let size = (SCRIPT_HEIGHT * SUBTITLE_SIZE).round();
    let margin = (SCRIPT_HEIGHT * SUBTITLE_MARGIN).round();
    format!(
        "subtitles=filename={BURN_FILE}:fontsdir='{FONTS_DIR}':\
         force_style='FontName=Arial,FontSize={size},Outline=1,Shadow=0,MarginV={margin}'"
    )
}

fn layer_track(
    graph: &mut Graph,
    input: &RenderInput<'_>,
    track: &EncoderTrack,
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
    let mut finishing = Vec::new();
    if input.burn_subtitles {
        finishing.push(burn_filter());
    }
    finishing.extend(feed_format(input.settings, input.backend));
    if finishing.is_empty() {
        finishing.push("null".to_string());
    }
    graph.line(format!("[{current}]{}[vout]", finishing.join(",")));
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

fn software_args(settings: &EncoderExportSettings) -> Vec<String> {
    let quality = match settings.rate_mode {
        EncoderRateMode::Crf => strings(&["-crf", &settings.crf.to_string()]),
        EncoderRateMode::Vbr => strings(&["-b:v", &format!("{}k", settings.bitrate_kbps)]),
    };
    let codec = settings.video_codec;
    let name = encoder_name(EncoderBackend::Cpu, codec).unwrap_or("libx264");
    let mut args = strings(&["-c:v", name]);
    match codec {
        EncoderVideoCodec::Prores => args.extend(strings(&[
            "-profile:v",
            "2",
            "-vendor",
            "apl0",
            "-pix_fmt",
            "yuv422p10le",
        ])),
        EncoderVideoCodec::Vp9 => {
            args.extend(strings(&["-row-mt", "1", "-pix_fmt", "yuv420p"]));
            if settings.rate_mode == EncoderRateMode::Crf {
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

fn nvenc_rate_args(settings: &EncoderExportSettings) -> Vec<String> {
    let quality = hardware_quality(settings.crf, NVENC_QUALITY_OFFSET);
    match settings.rate_mode {
        EncoderRateMode::Crf => strings(&["-cq", &quality, "-b:v", "0"]),
        EncoderRateMode::Vbr => vbr_args(settings.bitrate_kbps, true),
    }
}

fn qsv_rate_args(settings: &EncoderExportSettings) -> Vec<String> {
    match settings.rate_mode {
        EncoderRateMode::Crf => strings(&[
            "-global_quality",
            &hardware_quality(settings.crf, QSV_QUALITY_OFFSET),
        ]),
        EncoderRateMode::Vbr => vbr_args(settings.bitrate_kbps, false),
    }
}

fn amf_rate_args(settings: &EncoderExportSettings) -> Vec<String> {
    let crf = hardware_quality(settings.crf, AMF_QUALITY_OFFSET);
    match settings.rate_mode {
        EncoderRateMode::Crf => {
            strings(&["-rc", "cqp", "-qp_i", &crf, "-qp_p", &crf, "-qp_b", &crf])
        }
        EncoderRateMode::Vbr => {
            let mut args = strings(&["-rc", "vbr_peak"]);
            args.extend(vbr_args(settings.bitrate_kbps, false));
            args
        }
    }
}

fn hardware_args(settings: &EncoderExportSettings, backend: EncoderBackend) -> Vec<String> {
    let name = encoder_name(backend, settings.video_codec).unwrap_or("libx264");
    let mut args = strings(&["-c:v", name]);
    let (tuning, pixel_format, rate) = match backend {
        EncoderBackend::Nvenc => (
            strings(&["-preset", "p5", "-tune", "hq", "-rc", "vbr"]),
            "yuv420p",
            nvenc_rate_args(settings),
        ),
        EncoderBackend::Qsv => (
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

fn encoder_args(settings: &EncoderExportSettings, backend: EncoderBackend) -> Vec<String> {
    if backend == EncoderBackend::Cpu || !supports_hardware(settings.video_codec) {
        software_args(settings)
    } else {
        hardware_args(settings, backend)
    }
}

fn feed_format(settings: &EncoderExportSettings, backend: EncoderBackend) -> Option<String> {
    if backend == EncoderBackend::Cpu || !supports_hardware(settings.video_codec) {
        return None;
    }
    let format = if backend == EncoderBackend::Qsv {
        QSV_PIXEL_FORMAT
    } else {
        "yuv420p"
    };
    Some(format!("format={format}"))
}

fn video_codec_args(settings: &EncoderExportSettings, backend: EncoderBackend) -> Vec<String> {
    let mut args = encoder_args(settings, backend);
    if settings.video_codec == EncoderVideoCodec::H265
        && settings.container == EncoderContainer::Mp4
    {
        args.extend(strings(&["-tag:v", "hvc1"]));
    }
    let size = format!("{}x{}", settings.width, settings.height);
    args.extend(strings(&["-r", &settings.fps.to_string(), "-s", &size]));
    args
}

fn audio_codec_args(settings: &EncoderExportSettings) -> Vec<String> {
    let bitrate = format!("{}k", settings.audio_kbps.max(1));
    let mut args = match effective_audio_codec(settings) {
        EncoderAudioCodec::Aac => strings(&["-c:a", "aac", "-b:a", &bitrate]),
        EncoderAudioCodec::Opus => strings(&["-c:a", "libopus", "-b:a", &bitrate]),
        EncoderAudioCodec::Mp3 => strings(&["-c:a", "libmp3lame", "-b:a", &bitrate]),
        EncoderAudioCodec::Pcm => strings(&["-c:a", "pcm_s24le"]),
    };
    args.extend(strings(&["-ar", &SAMPLE_RATE.to_string(), "-ac", "2"]));
    args
}

fn output_args(
    settings: &EncoderExportSettings,
    backend: EncoderBackend,
    video: bool,
) -> Vec<String> {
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
        EncoderContainer::Mp4 | EncoderContainer::M4a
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
    let frame = Frame {
        width: settings.width,
        height: settings.height,
        fps: settings.fps,
    };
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
