use crate::features::postproduction::exporter::catalog::CANVAS_PREFIX;
use crate::features::postproduction::exporter::catalog::EFFECT_PREFIX;
use crate::features::postproduction::exporter::catalog::IMPORT_PREFIX;
use crate::features::postproduction::exporter::catalog::LIBRARY_IMAGE_PREFIX;
use crate::features::postproduction::exporter::catalog::LIBRARY_SOUND_PREFIX;
use crate::features::postproduction::exporter::catalog::LIBRARY_VIDEO_PREFIX;
use crate::features::postproduction::exporter::catalog::NARRATION_PREFIX;
use crate::features::postproduction::exporter::catalog::TITLE_PREFIX;
use crate::features::postproduction::exporter::models::ExporterClip;
use crate::features::postproduction::exporter::models::ExporterMedia;
use crate::features::postproduction::exporter::models::ExporterMediaKind;
use crate::features::postproduction::exporter::models::ExporterMediaSource;
use crate::features::postproduction::exporter::models::ExporterSpectrumStyle;
use crate::features::postproduction::exporter::models::ExporterTimeline;
use crate::features::postproduction::exporter::models::ExporterTrack;
use crate::features::postproduction::exporter::models::ExporterTrackKind;
use crate::features::preproduction::scripting::files::is_safe_id;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use std::collections::HashMap;
use std::collections::HashSet;

const MEDIA_ID_MAX: usize = 160;
const TEXT_MAX: usize = 2000;
const TRACK_NAME_MAX: usize = 80;
const COLOR_DIGITS: usize = 6;

pub const TRACKS_PER_KIND_MAX: usize = 32;

pub const SCALE_MIN: f64 = 5.0;
pub const SCALE_MAX: f64 = 400.0;
pub const OFFSET_LIMIT: f64 = 100.0;

pub const SPEED_MIN: f64 = 0.25;
pub const SPEED_MAX: f64 = 4.0;

pub fn track_kind_of(kind: ExporterMediaKind) -> ExporterTrackKind {
    match kind {
        ExporterMediaKind::Audio => ExporterTrackKind::Audio,
        ExporterMediaKind::Video
        | ExporterMediaKind::Image
        | ExporterMediaKind::Title
        | ExporterMediaKind::Spectrum => ExporterTrackKind::Video,
    }
}

pub fn guess_media(id: &str) -> (ExporterMediaKind, ExporterMediaSource) {
    if id.starts_with(NARRATION_PREFIX) {
        (ExporterMediaKind::Audio, ExporterMediaSource::Audiobook)
    } else if id.starts_with(LIBRARY_SOUND_PREFIX) {
        (ExporterMediaKind::Audio, ExporterMediaSource::Library)
    } else if id.starts_with(LIBRARY_IMAGE_PREFIX) {
        (ExporterMediaKind::Image, ExporterMediaSource::Library)
    } else if id.starts_with(IMPORT_PREFIX) {
        (ExporterMediaKind::Image, ExporterMediaSource::Import)
    } else if id.starts_with(LIBRARY_VIDEO_PREFIX) {
        (ExporterMediaKind::Video, ExporterMediaSource::Library)
    } else if id.starts_with(TITLE_PREFIX) {
        (ExporterMediaKind::Title, ExporterMediaSource::Title)
    } else if id.starts_with(EFFECT_PREFIX) {
        (ExporterMediaKind::Spectrum, ExporterMediaSource::Effect)
    } else if id.starts_with(CANVAS_PREFIX) {
        (ExporterMediaKind::Image, ExporterMediaSource::Canvas)
    } else {
        (ExporterMediaKind::Video, ExporterMediaSource::Storybook)
    }
}

pub fn missing_media(id: &str) -> ExporterMedia {
    let (kind, source) = guess_media(id);
    let reference = id.split_once(':').map_or(id, |(_, rest)| rest);
    let mut media = ExporterMedia::new(
        id.to_string(),
        kind,
        source,
        reference.to_string(),
        id.to_string(),
    );
    media.missing = true;
    media
}

fn known_kind(timeline: &ExporterTimeline, media_id: &str) -> Option<ExporterMediaKind> {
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

fn require_track_count(tracks: &[ExporterTrack], kind: ExporterTrackKind) -> AppResult<()> {
    let count = tracks.iter().filter(|track| track.kind == kind).count();
    if count > TRACKS_PER_KIND_MAX {
        return Err(AppError::invalid(format!(
            "a timeline holds at most {TRACKS_PER_KIND_MAX} tracks of each kind"
        )));
    }
    Ok(())
}

fn require_valid_tracks(tracks: &[ExporterTrack]) -> AppResult<()> {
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
    require_track_count(tracks, ExporterTrackKind::Video)?;
    require_track_count(tracks, ExporterTrackKind::Audio)
}

fn require_valid_clip(
    timeline: &ExporterTimeline,
    kinds: &HashMap<&str, ExporterTrackKind>,
    clip: &ExporterClip,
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
    if !is_valid_media_id(&clip.media_id) {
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
    let kind = known_kind(timeline, &clip.media_id);
    require_valid_spectrum(clip, kind)?;
    if kind.is_some_and(|kind| track_kind_of(kind) != *track_kind) {
        return Err(AppError::invalid(format!(
            "clip {} media does not fit track {}",
            clip.id, clip.track_id
        )));
    }
    Ok(())
}

fn require_valid_spectrum(clip: &ExporterClip, kind: Option<ExporterMediaKind>) -> AppResult<()> {
    let valid = match &clip.spectrum {
        Some(style) => is_valid_style(style),
        None => kind != Some(ExporterMediaKind::Spectrum),
    };
    if valid {
        Ok(())
    } else {
        Err(AppError::invalid(format!(
            "clip {} has a missing or malformed spectrum style",
            clip.id
        )))
    }
}

fn is_valid_style(style: &ExporterSpectrumStyle) -> bool {
    is_safe_id(&style.track_id)
        && parse_color(&style.color).is_some()
        && parse_color(&style.accent).is_some()
}

pub fn parse_color(text: &str) -> Option<[u8; 3]> {
    let digits = text.strip_prefix('#')?;
    let valid =
        digits.len() == COLOR_DIGITS && digits.bytes().all(|digit| digit.is_ascii_hexdigit());
    let value = u32::from_str_radix(digits, 16).ok().filter(|_| valid)?;
    let [_, red, green, blue] = value.to_be_bytes();
    Some([red, green, blue])
}

fn require_valid_numbers(clip: &ExporterClip) -> AppResult<()> {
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
        && clip.y.is_finite()
        && clip.speed.is_finite()
        && (SPEED_MIN..=SPEED_MAX).contains(&clip.speed);
    if valid {
        Ok(())
    } else {
        Err(AppError::invalid(format!(
            "clip {} has negative or invalid values",
            clip.id
        )))
    }
}

pub fn clamped_transform(clip: &ExporterClip) -> (f64, f64, f64) {
    (
        clip.x.clamp(-OFFSET_LIMIT, OFFSET_LIMIT),
        clip.y.clamp(-OFFSET_LIMIT, OFFSET_LIMIT),
        clip.scale.clamp(SCALE_MIN, SCALE_MAX),
    )
}

pub fn normalize_transform(clip: &mut ExporterClip) {
    (clip.x, clip.y, clip.scale) = clamped_transform(clip);
}

fn is_valid_media_id(media_id: &str) -> bool {
    !media_id.is_empty() && media_id.len() <= MEDIA_ID_MAX
}

fn require_no_overlap(timeline: &ExporterTimeline) -> AppResult<()> {
    let mut ordered: Vec<&ExporterClip> = timeline.clips.iter().collect();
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

pub fn require_valid_timeline(timeline: &ExporterTimeline) -> AppResult<()> {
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
    let kinds: HashMap<&str, ExporterTrackKind> = timeline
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
