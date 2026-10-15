use crate::features::postproduction::exporter::models::ExporterClip;
use crate::features::postproduction::exporter::models::ExporterFit;
use crate::features::postproduction::exporter::models::ExporterMediaKind;
use crate::features::postproduction::exporter::models::ExporterMotion;
use crate::features::postproduction::exporter::models::ExporterSequence;
use crate::features::postproduction::exporter::models::ExporterTrack;
use crate::features::postproduction::exporter::models::ExporterTrackKind;
use crate::features::postproduction::exporter::models::ExporterTransition;
use crate::features::postproduction::exporter::models::NORMAL_SPEED;
use crate::features::postproduction::exporter::rules::SPEED_MAX;
use crate::features::postproduction::exporter::rules::SPEED_MIN;
use crate::features::postproduction::exporter::rules::clamped_transform;
use crate::features::postproduction::exporter::service::ResolvedMedia;
use crate::features::postproduction::exporter::timeline::Placement;
use crate::features::postproduction::exporter::timeline::RenderRange;
use crate::features::postproduction::exporter::urls::file_url;
use std::collections::HashMap;
use std::fmt::Display;
use std::path::Path;

pub const PREMIERE_EXTENSION: &str = "xml";
pub const PREMIERE_PRESET: &str = "premiere-xml";

const FULL_PERCENT: f64 = 100.0;
const ZOOM_DELTA: f64 = 0.15;
const MAX_GAIN: f64 = 3.981_07;
const NTSC_EPSILON: f64 = 0.01;
const SCALE_EPSILON: f64 = 0.001;
const OFFSET_EPSILON: f64 = 0.01;
const SPEED_EPSILON: f64 = 0.0001;
const AUDIO_DEPTH: u32 = 16;
const AUDIO_CHANNELS: u32 = 2;
const INDENT: &str = "  ";

pub struct PremiereInput<'a> {
    pub name: &'a str,
    pub sequence: &'a ExporterSequence,
    pub tracks: &'a [ExporterTrack],
    pub clips: &'a [ExporterClip],
    pub media: &'a HashMap<String, ResolvedMedia>,
    pub range: RenderRange,
}

#[derive(Clone, Copy)]
struct Rate {
    timebase: u32,
    ntsc: bool,
    fps: f64,
}

struct Item<'a> {
    clip: &'a ExporterClip,
    media: &'a ResolvedMedia,
    file: &'a Path,
    place: Placement,
    start: i64,
    end: i64,
}

impl Item<'_> {
    fn frames(&self) -> i64 {
        self.end - self.start
    }

    fn source_frames(&self) -> i64 {
        (self.frames() as f64 * self.place.speed).round() as i64
    }

    fn is_retimed(&self) -> bool {
        self.kind() == ExporterMediaKind::Video
            && (self.place.speed - NORMAL_SPEED).abs() > SPEED_EPSILON
    }

    fn kind(&self) -> ExporterMediaKind {
        self.media.media.kind
    }
}

struct Picture {
    scale: f64,
    horiz: f64,
    vert: f64,
    box_factor: f64,
    crop: Option<Crop>,
}

struct Crop {
    horizontal: f64,
    vertical: f64,
}

struct Keyframes<T> {
    from: T,
    to: T,
    at: i64,
}

struct Xml {
    text: String,
    depth: usize,
}

impl Xml {
    fn new() -> Self {
        Self {
            text: String::from("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE xmeml>\n"),
            depth: 0,
        }
    }

    fn line(&mut self, content: &str) {
        self.text.push_str(&INDENT.repeat(self.depth));
        self.text.push_str(content);
        self.text.push('\n');
    }

    fn open(&mut self, tag: &str) {
        self.line(&format!("<{tag}>"));
        self.depth += 1;
    }

    fn open_with(&mut self, tag: &str, id: &str) {
        self.line(&format!("<{tag} id=\"{}\">", escape(id)));
        self.depth += 1;
    }

    fn close(&mut self, tag: &str) {
        self.depth = self.depth.saturating_sub(1);
        self.line(&format!("</{tag}>"));
    }

    fn leaf(&mut self, tag: &str, value: impl Display) {
        self.line(&format!("<{tag}>{}</{tag}>", escape(&value.to_string())));
    }
}

struct Writer<'a> {
    xml: Xml,
    rate: Rate,
    input: &'a PremiereInput<'a>,
    files: HashMap<String, usize>,
    clip_count: usize,
}

pub fn premiere_xml(input: &PremiereInput<'_>) -> String {
    let mut writer = Writer {
        xml: Xml::new(),
        rate: rate_of(input.sequence.fps),
        input,
        files: HashMap::new(),
        clip_count: 0,
    };
    writer.write_document();
    writer.xml.text
}

pub fn premiere_summary(sequence: &ExporterSequence) -> String {
    format!(
        "Premiere Pro XML · {}×{} · {}fps",
        sequence.width, sequence.height, sequence.fps
    )
}

fn rate_of(fps: f64) -> Rate {
    let timebase = fps.round().max(1.0);
    Rate {
        timebase: timebase as u32,
        ntsc: (timebase - fps).abs() > NTSC_EPSILON,
        fps,
    }
}

fn frame_at(ms: i64, rate: Rate) -> i64 {
    (ms as f64 * rate.fps / 1000.0).round() as i64
}

fn escape(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn flag(value: bool) -> &'static str {
    if value { "TRUE" } else { "FALSE" }
}

fn number(value: f64) -> String {
    let text = format!("{value:.4}");
    text.trim_end_matches('0').trim_end_matches('.').to_string()
}

fn accepts(track: ExporterTrackKind, kind: ExporterMediaKind) -> bool {
    match track {
        ExporterTrackKind::Video => {
            matches!(kind, ExporterMediaKind::Video | ExporterMediaKind::Image)
        }
        ExporterTrackKind::Audio => kind == ExporterMediaKind::Audio,
    }
}

fn is_marker_kind(kind: ExporterMediaKind) -> bool {
    matches!(kind, ExporterMediaKind::Title | ExporterMediaKind::Spectrum)
}

pub fn fit_ratio(fit: ExporterFit, frame: (f64, f64), media: (f64, f64)) -> f64 {
    let (horizontal, vertical) = (frame.0 / media.0, frame.1 / media.1);
    match fit {
        ExporterFit::Cover => horizontal.max(vertical),
        ExporterFit::Contain => horizontal.min(vertical),
    }
}

fn media_size(media: &ResolvedMedia) -> Option<(f64, f64)> {
    let width = f64::from(media.media.width.filter(|width| *width > 0)?);
    let height = f64::from(media.media.height.filter(|height| *height > 0)?);
    Some((width, height))
}

fn is_plain(x: f64, y: f64, factor: f64) -> bool {
    x.abs() < OFFSET_EPSILON && y.abs() < OFFSET_EPSILON && (factor - 1.0).abs() < SCALE_EPSILON
}

fn crop_of(fit: ExporterFit, scaled: (f64, f64), frame_box: (f64, f64)) -> Option<Crop> {
    if fit != ExporterFit::Cover {
        return None;
    }
    let horizontal = ((scaled.0 - frame_box.0) / 2.0).max(0.0) / scaled.0 * FULL_PERCENT;
    let vertical = ((scaled.1 - frame_box.1) / 2.0).max(0.0) / scaled.1 * FULL_PERCENT;
    (horizontal > SCALE_EPSILON || vertical > SCALE_EPSILON).then_some(Crop {
        horizontal,
        vertical,
    })
}

fn picture_of(item: &Item<'_>, sequence: &ExporterSequence) -> Picture {
    let (x, y, scale) = clamped_transform(item.clip);
    let box_factor = scale / FULL_PERCENT;
    let frame = (f64::from(sequence.width), f64::from(sequence.height));
    let Some(size) = media_size(item.media) else {
        return Picture {
            scale,
            horiz: x / FULL_PERCENT,
            vert: y / FULL_PERCENT,
            box_factor,
            crop: None,
        };
    };
    let ratio = box_factor * fit_ratio(item.clip.fit, frame, size);
    let scaled = (size.0 * ratio, size.1 * ratio);
    let frame_box = (frame.0 * box_factor, frame.1 * box_factor);
    let crop = if is_plain(x, y, box_factor) {
        None
    } else {
        crop_of(item.clip.fit, scaled, frame_box)
    };
    Picture {
        scale: ratio * FULL_PERCENT,
        horiz: x / FULL_PERCENT,
        vert: y / FULL_PERCENT,
        box_factor,
        crop,
    }
}

fn zoom_keys(picture: &Picture, motion: ExporterMotion, frames: i64) -> Option<Keyframes<f64>> {
    let zoomed = picture.scale * (1.0 + ZOOM_DELTA);
    match motion {
        ExporterMotion::ZoomIn => Some(Keyframes {
            from: picture.scale,
            to: zoomed,
            at: frames,
        }),
        ExporterMotion::ZoomOut => Some(Keyframes {
            from: zoomed,
            to: picture.scale,
            at: frames,
        }),
        _ => None,
    }
}

fn pan_keys(picture: &Picture, motion: ExporterMotion, frames: i64) -> Option<Keyframes<f64>> {
    let shift = ZOOM_DELTA / 2.0 * picture.box_factor;
    let (left, right) = (picture.horiz - shift, picture.horiz + shift);
    match motion {
        ExporterMotion::PanLeft => Some(Keyframes {
            from: left,
            to: right,
            at: frames,
        }),
        ExporterMotion::PanRight => Some(Keyframes {
            from: right,
            to: left,
            at: frames,
        }),
        _ => None,
    }
}

fn fade_keys(clip: &ExporterClip, item_frames: i64, rate: Rate) -> Option<Keyframes<f64>> {
    let frames = frame_at(clip.transition_ms, rate).min(item_frames);
    (clip.transition != ExporterTransition::Cut && frames > 0).then_some(Keyframes {
        from: 0.0,
        to: clip.opacity.clamp(0.0, FULL_PERCENT),
        at: frames,
    })
}

fn item_media_frames(item: &Item<'_>, rate: Rate, source_in: i64) -> i64 {
    let natural = frame_at(item.media.media.duration_ms, rate);
    natural.max(source_in + item.source_frames())
}

fn source_in(item: &Item<'_>, rate: Rate) -> i64 {
    if item.kind() == ExporterMediaKind::Image {
        0
    } else {
        frame_at(item.place.in_ms, rate)
    }
}

fn file_name_of(path: &Path) -> String {
    path.file_name()
        .map_or_else(String::new, |name| name.to_string_lossy().into_owned())
}

impl<'a> Writer<'a> {
    fn write_document(&mut self) {
        let input = self.input;
        let duration = frame_at(input.range.duration_ms(), self.rate);
        self.xml.line("<xmeml version=\"4\">");
        self.xml.depth += 1;
        self.xml.open_with("sequence", "sequence-1");
        self.xml.leaf("name", input.name);
        self.xml.leaf("duration", duration);
        self.write_rate();
        self.write_timecode();
        self.xml.open("media");
        self.write_video();
        self.write_audio();
        self.xml.close("media");
        self.write_markers();
        self.xml.close("sequence");
        self.xml.close("xmeml");
    }

    fn write_rate(&mut self) {
        self.xml.open("rate");
        self.xml.leaf("timebase", self.rate.timebase);
        self.xml.leaf("ntsc", flag(self.rate.ntsc));
        self.xml.close("rate");
    }

    fn write_timecode(&mut self) {
        self.xml.open("timecode");
        self.write_rate();
        self.xml.leaf("string", "00:00:00:00");
        self.xml.leaf("frame", 0);
        self.xml.leaf("displayformat", "NDF");
        self.xml.close("timecode");
    }

    fn write_picture_format(&mut self, width: u32, height: u32) {
        self.xml.open("samplecharacteristics");
        self.write_rate();
        self.xml.leaf("width", width);
        self.xml.leaf("height", height);
        self.xml.leaf("anamorphic", "FALSE");
        self.xml.leaf("pixelaspectratio", "square");
        self.xml.leaf("fielddominance", "none");
        self.xml.close("samplecharacteristics");
    }

    fn write_sound_format(&mut self) {
        self.xml.open("samplecharacteristics");
        self.xml.leaf("depth", AUDIO_DEPTH);
        self.xml.leaf("samplerate", self.input.sequence.sample_rate);
        self.xml.close("samplecharacteristics");
    }

    fn write_video(&mut self) {
        let sequence = self.input.sequence;
        self.xml.open("video");
        self.xml.open("format");
        self.write_picture_format(sequence.width, sequence.height);
        self.xml.close("format");
        let tracks: Vec<&ExporterTrack> = self
            .input
            .tracks
            .iter()
            .rev()
            .filter(|track| track.kind == ExporterTrackKind::Video)
            .collect();
        for track in tracks {
            self.write_track(track, !track.hidden);
        }
        self.xml.close("video");
    }

    fn write_audio(&mut self) {
        self.xml.open("audio");
        self.xml.leaf("numOutputChannels", AUDIO_CHANNELS);
        self.xml.open("format");
        self.write_sound_format();
        self.xml.close("format");
        let tracks: Vec<&ExporterTrack> = self
            .input
            .tracks
            .iter()
            .filter(|track| track.kind == ExporterTrackKind::Audio)
            .collect();
        for track in tracks {
            self.write_track(track, !track.muted);
        }
        self.xml.close("audio");
    }

    fn write_track(&mut self, track: &ExporterTrack, enabled: bool) {
        self.xml.open("track");
        self.xml.leaf("enabled", flag(enabled));
        self.xml.leaf("locked", flag(track.locked));
        for item in self.track_items(track) {
            self.write_clip(&item);
        }
        self.xml.close("track");
    }

    fn track_items(&self, track: &ExporterTrack) -> Vec<Item<'a>> {
        let input = self.input;
        let mut placed: Vec<(&'a ExporterClip, Placement)> = input
            .clips
            .iter()
            .filter(|clip| clip.track_id == track.id)
            .filter_map(|clip| input.range.place(clip).map(|place| (clip, place)))
            .collect();
        placed.sort_by_key(|(_, place)| place.start_ms);
        let mut items = Vec::new();
        let mut cursor = 0;
        for (clip, place) in placed {
            let Some(item) = self.item_of(track, clip, place, cursor) else {
                continue;
            };
            cursor = item.end;
            items.push(item);
        }
        items
    }

    fn item_of(
        &self,
        track: &ExporterTrack,
        clip: &'a ExporterClip,
        place: Placement,
        cursor: i64,
    ) -> Option<Item<'a>> {
        let media = self
            .input
            .media
            .get(&clip.media_id)
            .filter(|media| !media.media.missing && accepts(track.kind, media.media.kind))?;
        let file = media.file.as_deref()?;
        let natural_start = frame_at(place.start_ms, self.rate);
        let start = natural_start.max(cursor);
        let end = frame_at(place.start_ms + place.duration_ms, self.rate);
        if end <= start {
            return None;
        }
        let trimmed_ms = ((start - natural_start) as f64 * 1000.0 / self.rate.fps).round() as i64;
        Some(Item {
            clip,
            media,
            file,
            place: Placement {
                in_ms: place.in_ms + trimmed_ms,
                ..place
            },
            start,
            end,
        })
    }

    fn write_clip(&mut self, item: &Item<'_>) {
        self.clip_count += 1;
        let source_in = source_in(item, self.rate);
        let media_frames = item_media_frames(item, self.rate, source_in);
        self.xml
            .open_with("clipitem", &format!("clipitem-{}", self.clip_count));
        self.xml.leaf("name", &item.media.media.name);
        self.xml.leaf("enabled", "TRUE");
        self.xml.leaf("duration", media_frames);
        self.write_rate();
        self.xml.leaf("start", item.start);
        self.xml.leaf("end", item.end);
        self.xml.leaf("in", source_in);
        self.xml.leaf("out", source_in + item.source_frames());
        self.write_file(item, media_frames);
        if item.kind() == ExporterMediaKind::Audio {
            self.write_audio_filters(item);
        } else {
            self.write_video_filters(item, source_in);
        }
        self.xml.close("clipitem");
    }

    fn write_file(&mut self, item: &Item<'_>, media_frames: i64) {
        let next = self.files.len() + 1;
        let media_id = item.media.media.id.clone();
        if let Some(index) = self.files.get(&media_id) {
            self.xml.line(&format!("<file id=\"file-{index}\"/>"));
            return;
        }
        self.files.insert(media_id, next);
        self.xml.open_with("file", &format!("file-{next}"));
        self.xml.leaf("name", file_name_of(item.file));
        self.xml.leaf("pathurl", file_url(item.file));
        self.write_rate();
        self.xml.leaf("duration", media_frames);
        self.xml.open("media");
        if item.kind() == ExporterMediaKind::Audio {
            self.write_file_audio();
        } else {
            self.write_file_video(item);
        }
        self.xml.close("media");
        self.xml.close("file");
    }

    fn write_file_video(&mut self, item: &Item<'_>) {
        let sequence = self.input.sequence;
        let width = item.media.media.width.unwrap_or(sequence.width);
        let height = item.media.media.height.unwrap_or(sequence.height);
        self.xml.open("video");
        self.write_picture_format(width, height);
        self.xml.close("video");
    }

    fn write_file_audio(&mut self) {
        self.xml.open("audio");
        self.write_sound_format();
        self.xml.leaf("channelcount", AUDIO_CHANNELS);
        self.xml.close("audio");
    }

    fn write_video_filters(&mut self, item: &Item<'_>, source_in: i64) {
        let picture = picture_of(item, self.input.sequence);
        let motion = if item.kind() == ExporterMediaKind::Image {
            item.clip.motion
        } else {
            ExporterMotion::None
        };
        self.write_basic_motion(&picture, motion, item.frames(), source_in);
        if let Some(crop) = &picture.crop {
            self.write_crop(crop);
        }
        self.write_opacity(item, source_in);
        if item.is_retimed() {
            self.write_time_remap(item.place.speed);
        }
    }

    fn write_time_remap(&mut self, speed: f64) {
        self.open_effect("Time Remap", "timeremap", "motion", "video");
        let range = (SPEED_MIN * FULL_PERCENT, SPEED_MAX * FULL_PERCENT);
        self.write_scalar("speed", "speed", range, speed * FULL_PERCENT);
        self.open_parameter("reverse", "reverse", None);
        self.xml.leaf("value", "FALSE");
        self.xml.close("parameter");
        self.close_effect();
    }

    fn open_effect(&mut self, name: &str, id: &str, category: &str, media_type: &str) {
        self.xml.open("filter");
        self.xml.open("effect");
        self.xml.leaf("name", name);
        self.xml.leaf("effectid", id);
        self.xml.leaf("effectcategory", category);
        self.xml.leaf("effecttype", category);
        self.xml.leaf("mediatype", media_type);
    }

    fn close_effect(&mut self) {
        self.xml.close("effect");
        self.xml.close("filter");
    }

    fn open_parameter(&mut self, id: &str, name: &str, range: Option<(f64, f64)>) {
        self.xml.open("parameter");
        self.xml.leaf("parameterid", id);
        self.xml.leaf("name", name);
        if let Some((min, max)) = range {
            self.xml.leaf("valuemin", number(min));
            self.xml.leaf("valuemax", number(max));
        }
    }

    fn write_scalar(&mut self, id: &str, name: &str, range: (f64, f64), value: f64) {
        self.open_parameter(id, name, Some(range));
        self.xml.leaf("value", number(value));
        self.xml.close("parameter");
    }

    fn write_scalar_keys(
        &mut self,
        id: &str,
        name: &str,
        range: (f64, f64),
        keys: &Keyframes<f64>,
        offset: i64,
    ) {
        self.open_parameter(id, name, Some(range));
        self.xml.leaf("value", number(keys.from));
        self.write_scalar_key(offset, keys.from);
        self.write_scalar_key(offset + keys.at, keys.to);
        self.xml.close("parameter");
    }

    fn write_scalar_key(&mut self, when: i64, value: f64) {
        self.xml.open("keyframe");
        self.xml.leaf("when", when);
        self.xml.leaf("value", number(value));
        self.xml.close("keyframe");
    }

    fn write_point(&mut self, horiz: f64, vert: f64) {
        self.xml.open("value");
        self.xml.leaf("horiz", number(horiz));
        self.xml.leaf("vert", number(vert));
        self.xml.close("value");
    }

    fn write_point_key(&mut self, when: i64, horiz: f64, vert: f64) {
        self.xml.open("keyframe");
        self.xml.leaf("when", when);
        self.write_point(horiz, vert);
        self.xml.close("keyframe");
    }

    fn write_center(&mut self, picture: &Picture, pan: Option<&Keyframes<f64>>, offset: i64) {
        self.open_parameter("center", "Center", None);
        match pan {
            Some(keys) => {
                self.write_point(keys.from, picture.vert);
                self.write_point_key(offset, keys.from, picture.vert);
                self.write_point_key(offset + keys.at, keys.to, picture.vert);
            }
            None => self.write_point(picture.horiz, picture.vert),
        }
        self.xml.close("parameter");
    }

    fn write_basic_motion(
        &mut self,
        picture: &Picture,
        motion: ExporterMotion,
        frames: i64,
        offset: i64,
    ) {
        let scale_range = (0.0, 1000.0);
        let zoom = zoom_keys(picture, motion, frames);
        let pan = pan_keys(picture, motion, frames);
        self.open_effect("Basic Motion", "basic", "motion", "video");
        match (&zoom, &pan) {
            (Some(keys), _) => self.write_scalar_keys("scale", "Scale", scale_range, keys, offset),
            (None, Some(_)) => self.write_scalar(
                "scale",
                "Scale",
                scale_range,
                picture.scale * (1.0 + ZOOM_DELTA),
            ),
            (None, None) => self.write_scalar("scale", "Scale", scale_range, picture.scale),
        }
        self.write_center(picture, pan.as_ref(), offset);
        self.close_effect();
    }

    fn write_crop(&mut self, crop: &Crop) {
        let range = (0.0, FULL_PERCENT);
        self.open_effect("Crop", "crop", "motion", "video");
        self.write_scalar("left", "left", range, crop.horizontal);
        self.write_scalar("right", "right", range, crop.horizontal);
        self.write_scalar("top", "top", range, crop.vertical);
        self.write_scalar("bottom", "bottom", range, crop.vertical);
        self.close_effect();
    }

    fn write_opacity(&mut self, item: &Item<'_>, offset: i64) {
        let opacity = item.clip.opacity.clamp(0.0, FULL_PERCENT);
        let fade = fade_keys(item.clip, item.frames(), self.rate);
        if fade.is_none() && opacity >= FULL_PERCENT {
            return;
        }
        let range = (0.0, FULL_PERCENT);
        self.open_effect("Opacity", "opacity", "motion", "video");
        match &fade {
            Some(keys) => self.write_scalar_keys("opacity", "opacity", range, keys, offset),
            None => self.write_scalar("opacity", "opacity", range, opacity),
        }
        self.close_effect();
    }

    fn write_audio_filters(&mut self, item: &Item<'_>) {
        let gain = (item.clip.volume / FULL_PERCENT).clamp(0.0, MAX_GAIN);
        if (gain - 1.0).abs() > SCALE_EPSILON {
            self.open_effect("Audio Levels", "audiolevels", "audiolevels", "audio");
            self.write_scalar("level", "Level", (0.0, MAX_GAIN), gain);
            self.close_effect();
        }
        self.xml.open("sourcetrack");
        self.xml.leaf("mediatype", "audio");
        self.xml.leaf("trackindex", 1);
        self.xml.close("sourcetrack");
    }

    fn write_markers(&mut self) {
        let input = self.input;
        let mut markers: Vec<(&ExporterClip, &ResolvedMedia, Placement)> = input
            .clips
            .iter()
            .filter_map(|clip| {
                let media = input.media.get(&clip.media_id)?;
                let place = input.range.place(clip)?;
                is_marker_kind(media.media.kind).then_some((clip, media, place))
            })
            .collect();
        markers.sort_by_key(|(_, _, place)| place.start_ms);
        for (clip, media, place) in markers {
            self.write_marker(clip, media, place);
        }
    }

    fn write_marker(&mut self, clip: &ExporterClip, media: &ResolvedMedia, place: Placement) {
        self.xml.open("marker");
        self.xml.leaf("name", &media.media.name);
        self.xml.leaf("comment", clip.text.trim());
        self.xml.leaf("in", frame_at(place.start_ms, self.rate));
        self.xml.leaf(
            "out",
            frame_at(place.start_ms + place.duration_ms, self.rate),
        );
        self.xml.close("marker");
    }
}
