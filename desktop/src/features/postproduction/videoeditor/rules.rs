use crate::features::postproduction::videoeditor::catalog::CANVAS_PREFIX;
use crate::features::postproduction::videoeditor::catalog::EFFECT_PREFIX;
use crate::features::postproduction::videoeditor::catalog::IMPORT_PREFIX;
use crate::features::postproduction::videoeditor::catalog::LIBRARY_IMAGE_PREFIX;
use crate::features::postproduction::videoeditor::catalog::LIBRARY_SOUND_PREFIX;
use crate::features::postproduction::videoeditor::catalog::LIBRARY_VIDEO_PREFIX;
use crate::features::postproduction::videoeditor::catalog::NARRATION_PREFIX;
use crate::features::postproduction::videoeditor::catalog::TITLE_PREFIX;
use crate::features::postproduction::videoeditor::models::EncoderClip;
use crate::features::postproduction::videoeditor::models::EncoderMedia;
use crate::features::postproduction::videoeditor::models::EncoderMediaKind;
use crate::features::postproduction::videoeditor::models::EncoderMediaSource;
use crate::features::postproduction::videoeditor::models::EncoderSpectrum;
use crate::features::postproduction::videoeditor::models::EncoderTimeline;
use crate::features::postproduction::videoeditor::models::EncoderTrack;
use crate::features::postproduction::videoeditor::models::EncoderTrackKind;
use crate::features::postproduction::videoeditor::spectrum::default_spectrum;
use crate::features::postproduction::videoeditor::spectrum_draw::is_hex_color;
use crate::features::preproduction::scripting::files::is_safe_id;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use std::collections::HashMap;
use std::collections::HashSet;

const MEDIA_ID_MAX: usize = 160;
const TEXT_MAX: usize = 2000;
const TRACK_NAME_MAX: usize = 80;

pub const TRACKS_PER_KIND_MAX: usize = 32;

pub const SCALE_MIN: f64 = 5.0;
pub const SCALE_MAX: f64 = 400.0;
pub const OFFSET_LIMIT: f64 = 100.0;

const POINT_MIN: f64 = -50.0;
const POINT_MAX: f64 = 150.0;
const HZ_MIN: f64 = 1.0;
const HZ_MAX: f64 = 22050.0;
const BANDS_MIN: u32 = 1;
const BANDS_MAX: u32 = 512;
const MAX_HEIGHT_MAX: f64 = 4000.0;
const DURATION_MIN: f64 = 1.0;
const DURATION_MAX: f64 = 1000.0;
const OFFSET_MS_LIMIT: f64 = 5000.0;
const THICKNESS_MAX: f64 = 50.0;
const FULL_PERCENT: f64 = 100.0;
const HUE_SHIFT_LIMIT: f64 = 1440.0;
const FALLBACK_COLOR: &str = "#ffffff";

pub fn track_kind_of(kind: EncoderMediaKind) -> EncoderTrackKind {
    match kind {
        EncoderMediaKind::Audio => EncoderTrackKind::Audio,
        EncoderMediaKind::Video
        | EncoderMediaKind::Image
        | EncoderMediaKind::Title
        | EncoderMediaKind::Spectrum => EncoderTrackKind::Video,
    }
}

pub fn guess_media(id: &str) -> (EncoderMediaKind, EncoderMediaSource) {
    if id.starts_with(NARRATION_PREFIX) {
        (EncoderMediaKind::Audio, EncoderMediaSource::Audiobook)
    } else if id.starts_with(LIBRARY_SOUND_PREFIX) {
        (EncoderMediaKind::Audio, EncoderMediaSource::Library)
    } else if id.starts_with(LIBRARY_IMAGE_PREFIX) {
        (EncoderMediaKind::Image, EncoderMediaSource::Library)
    } else if id.starts_with(IMPORT_PREFIX) {
        (EncoderMediaKind::Image, EncoderMediaSource::Import)
    } else if id.starts_with(LIBRARY_VIDEO_PREFIX) {
        (EncoderMediaKind::Video, EncoderMediaSource::Library)
    } else if id.starts_with(TITLE_PREFIX) {
        (EncoderMediaKind::Title, EncoderMediaSource::Title)
    } else if id.starts_with(EFFECT_PREFIX) {
        (EncoderMediaKind::Spectrum, EncoderMediaSource::Effect)
    } else if id.starts_with(CANVAS_PREFIX) {
        (EncoderMediaKind::Image, EncoderMediaSource::Canvas)
    } else {
        (EncoderMediaKind::Image, EncoderMediaSource::Storyboard)
    }
}

pub fn missing_media(id: &str) -> EncoderMedia {
    let (kind, source) = guess_media(id);
    let reference = id.split_once(':').map_or(id, |(_, rest)| rest);
    let mut media = EncoderMedia::new(
        id.to_string(),
        kind,
        source,
        reference.to_string(),
        id.to_string(),
    );
    media.missing = true;
    media
}

fn known_kind(timeline: &EncoderTimeline, media_id: &str) -> Option<EncoderMediaKind> {
    let declared = timeline
        .media
        .iter()
        .find(|media| media.id == media_id && !media.missing)
        .map(|media| media.kind);
    declared.or_else(|| {
        let ambiguous = media_id.starts_with(CANVAS_PREFIX);
        (!ambiguous).then(|| guess_media(media_id).0)
    })
}

fn require_track_count(tracks: &[EncoderTrack], kind: EncoderTrackKind) -> AppResult<()> {
    let count = tracks.iter().filter(|track| track.kind == kind).count();
    if count > TRACKS_PER_KIND_MAX {
        return Err(AppError::invalid(format!(
            "a timeline holds at most {TRACKS_PER_KIND_MAX} tracks of each kind"
        )));
    }
    Ok(())
}

fn require_valid_tracks(tracks: &[EncoderTrack]) -> AppResult<()> {
    let mut seen = HashSet::new();
    for track in tracks {
        if !is_safe_id(&track.id) {
            return Err(AppError::invalid(format!(
                "track id {:?} is malformed",
                track.id
            )));
        }
        if !seen.insert(track.id.as_str()) {
            return Err(AppError::invalid(format!(
                "track id {} is duplicated",
                track.id
            )));
        }
        if track.name.chars().count() > TRACK_NAME_MAX {
            return Err(AppError::invalid(format!(
                "track {} name is too long",
                track.id
            )));
        }
    }
    require_track_count(tracks, EncoderTrackKind::Video)?;
    require_track_count(tracks, EncoderTrackKind::Audio)
}

fn require_valid_clip(
    timeline: &EncoderTimeline,
    kinds: &HashMap<&str, EncoderTrackKind>,
    clip: &EncoderClip,
) -> AppResult<()> {
    if !is_safe_id(&clip.id) {
        return Err(AppError::invalid(format!(
            "clip id {:?} is malformed",
            clip.id
        )));
    }
    let Some(track_kind) = kinds.get(clip.track_id.as_str()) else {
        return Err(AppError::invalid(format!(
            "clip {} uses unknown track {}",
            clip.id, clip.track_id
        )));
    };
    if clip.media_id.is_empty() || clip.media_id.len() > MEDIA_ID_MAX {
        return Err(AppError::invalid(format!(
            "clip {} has a malformed media id",
            clip.id
        )));
    }
    require_valid_numbers(clip)?;
    if clip.text.len() > TEXT_MAX {
        return Err(AppError::invalid(format!(
            "clip {} text is too long",
            clip.id
        )));
    }
    let mismatch =
        known_kind(timeline, &clip.media_id).is_some_and(|kind| track_kind_of(kind) != *track_kind);
    if mismatch {
        return Err(AppError::invalid(format!(
            "clip {} media does not fit track {}",
            clip.id, clip.track_id
        )));
    }
    Ok(())
}

fn require_valid_numbers(clip: &EncoderClip) -> AppResult<()> {
    let times = [
        clip.start_ms,
        clip.in_ms,
        clip.duration_ms,
        clip.transition_ms,
    ];
    let levels = [clip.volume, clip.opacity, clip.scale];
    let valid = times.iter().all(|time| *time >= 0)
        && levels
            .iter()
            .all(|level| level.is_finite() && *level >= 0.0)
        && clip.x.is_finite()
        && clip.y.is_finite();
    if valid {
        Ok(())
    } else {
        Err(AppError::invalid(format!(
            "clip {} has negative or invalid values",
            clip.id
        )))
    }
}

pub fn clamped_transform(clip: &EncoderClip) -> (f64, f64, f64) {
    (
        clip.x.clamp(-OFFSET_LIMIT, OFFSET_LIMIT),
        clip.y.clamp(-OFFSET_LIMIT, OFFSET_LIMIT),
        clip.scale.clamp(SCALE_MIN, SCALE_MAX),
    )
}

pub fn normalize_transform(clip: &mut EncoderClip) {
    (clip.x, clip.y, clip.scale) = clamped_transform(clip);
}

pub fn normalize_spectrum(clip: &mut EncoderClip) {
    if let Some(spectrum) = clip.spectrum.as_mut() {
        sanitize_spectrum(spectrum);
    }
}

pub fn effective_spectrum(clip: &EncoderClip) -> EncoderSpectrum {
    let mut spectrum = clip.spectrum.clone().unwrap_or_else(default_spectrum);
    sanitize_spectrum(&mut spectrum);
    spectrum
}

pub fn sanitize_spectrum(spectrum: &mut EncoderSpectrum) {
    if !is_safe_id(&spectrum.track_id) {
        spectrum.track_id.clear();
    }
    for point in [
        &mut spectrum.start_x,
        &mut spectrum.start_y,
        &mut spectrum.end_x,
        &mut spectrum.end_y,
    ] {
        *point = bounded(*point, POINT_MIN, POINT_MAX);
    }
    spectrum.start_hz = bounded(spectrum.start_hz, HZ_MIN, HZ_MAX - 1.0);
    spectrum.end_hz = bounded(spectrum.end_hz, spectrum.start_hz + 1.0, HZ_MAX);
    spectrum.bands = spectrum.bands.clamp(BANDS_MIN, BANDS_MAX);
    spectrum.max_height = bounded(spectrum.max_height, 0.0, MAX_HEIGHT_MAX);
    spectrum.duration_ms = bounded(spectrum.duration_ms, DURATION_MIN, DURATION_MAX);
    spectrum.offset_ms = bounded(spectrum.offset_ms, -OFFSET_MS_LIMIT, OFFSET_MS_LIMIT);
    spectrum.thickness = bounded(spectrum.thickness, 0.0, THICKNESS_MAX);
    spectrum.softness = bounded(spectrum.softness, 0.0, FULL_PERCENT);
    spectrum.hue_shift = bounded(spectrum.hue_shift, -HUE_SHIFT_LIMIT, HUE_SHIFT_LIMIT);
    for color in [&mut spectrum.inside_color, &mut spectrum.outside_color] {
        if !is_hex_color(color) {
            *color = FALLBACK_COLOR.to_string();
        }
    }
}

fn bounded(value: f64, low: f64, high: f64) -> f64 {
    if value.is_finite() {
        value.clamp(low, high)
    } else {
        0.0_f64.clamp(low, high)
    }
}

fn require_no_overlap(timeline: &EncoderTimeline) -> AppResult<()> {
    let mut ordered: Vec<&EncoderClip> = timeline.clips.iter().collect();
    ordered.sort_by(|left, right| {
        left.track_id
            .cmp(&right.track_id)
            .then(left.start_ms.cmp(&right.start_ms))
    });
    for pair in ordered.windows(2) {
        let (earlier, later) = (pair[0], pair[1]);
        let end = earlier.start_ms + earlier.duration_ms;
        if earlier.track_id == later.track_id && end > later.start_ms {
            return Err(AppError::invalid(format!(
                "clips {} and {} overlap on track {}",
                earlier.id, later.id, earlier.track_id
            )));
        }
    }
    Ok(())
}

pub fn require_valid_timeline(timeline: &EncoderTimeline) -> AppResult<()> {
    let sequence = &timeline.sequence;
    let valid_sequence = sequence.width > 0
        && sequence.height > 0
        && sequence.sample_rate > 0
        && sequence.fps.is_finite()
        && sequence.fps > 0.0;
    if !valid_sequence {
        return Err(AppError::invalid("sequence settings are invalid"));
    }
    require_valid_tracks(&timeline.tracks)?;
    let kinds: HashMap<&str, EncoderTrackKind> = timeline
        .tracks
        .iter()
        .map(|track| (track.id.as_str(), track.kind))
        .collect();
    let mut seen = HashSet::new();
    for clip in &timeline.clips {
        require_valid_clip(timeline, &kinds, clip)?;
        if !seen.insert(clip.id.as_str()) {
            return Err(AppError::invalid(format!(
                "clip id {} is duplicated",
                clip.id
            )));
        }
    }
    require_no_overlap(timeline)
}
