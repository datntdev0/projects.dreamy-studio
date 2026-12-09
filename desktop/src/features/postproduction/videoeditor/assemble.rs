use crate::features::postproduction::videoeditor::models::ENCODER_SCHEMA;
use crate::features::postproduction::videoeditor::models::EncoderClip;
use crate::features::postproduction::videoeditor::models::EncoderFile;
use crate::features::postproduction::videoeditor::models::EncoderFit;
use crate::features::postproduction::videoeditor::models::EncoderMotion;
use crate::features::postproduction::videoeditor::models::EncoderSequence;
use crate::features::postproduction::videoeditor::models::EncoderTrack;
use crate::features::postproduction::videoeditor::models::EncoderTrackKind;
use crate::features::postproduction::videoeditor::models::EncoderTransition;

pub const PICTURE_TRACK: &str = "v1";
pub const TITLE_TRACK: &str = "v2";
pub const NARRATION_TRACK: &str = "a1";
pub const MAIN_TITLE_MEDIA: &str = "title:main";

const STILL_MS: i64 = 4000;
const MIN_FRAME_MS: i64 = 2000;
pub const TITLE_MS: i64 = 3000;
pub const DISSOLVE_MS: i64 = 500;
pub const OPENING_FADE_MS: i64 = 800;
pub const TITLE_FADE_MS: i64 = 500;
pub const FULL_LEVEL: f64 = 100.0;

pub struct AssembleInput<'a> {
    pub unit_title: &'a str,
    pub frame_media_ids: &'a [String],
    pub narration: Option<(&'a str, i64)>,
    pub updated_at: String,
}

pub fn frame_durations(count: usize, narration_ms: Option<i64>) -> Vec<i64> {
    let Some(total) = narration_ms else {
        return vec![STILL_MS; count];
    };
    if count == 0 {
        return Vec::new();
    }
    let share = (total / count as i64).max(MIN_FRAME_MS);
    let mut durations = vec![share; count];
    let last = (total - share * (count as i64 - 1)).max(MIN_FRAME_MS);
    durations[count - 1] = last;
    durations
}

pub fn clip(
    number: usize,
    track_id: &str,
    media_id: &str,
    start_ms: i64,
    duration_ms: i64,
) -> EncoderClip {
    EncoderClip {
        id: format!("c{number}"),
        track_id: track_id.to_string(),
        media_id: media_id.to_string(),
        start_ms,
        in_ms: 0,
        duration_ms,
        volume: 0.0,
        opacity: FULL_LEVEL,
        scale: FULL_LEVEL,
        x: 0.0,
        y: 0.0,
        fit: EncoderFit::Cover,
        motion: EncoderMotion::None,
        transition: EncoderTransition::Cut,
        transition_ms: DISSOLVE_MS,
        text: String::new(),
        spectrum: None,
    }
}

fn picture_clip(number: usize, media_id: &str, start_ms: i64, duration_ms: i64) -> EncoderClip {
    let index = number - 1;
    let mut picture = clip(number, PICTURE_TRACK, media_id, start_ms, duration_ms);
    picture.motion = if index.is_multiple_of(2) {
        EncoderMotion::ZoomIn
    } else {
        EncoderMotion::ZoomOut
    };
    let opening = index == 0;
    picture.transition = if opening {
        EncoderTransition::Fade
    } else {
        EncoderTransition::Dissolve
    };
    picture.transition_ms = if opening {
        OPENING_FADE_MS
    } else {
        DISSOLVE_MS
    };
    picture
}

pub fn track(id: &str, kind: EncoderTrackKind, name: &str) -> EncoderTrack {
    EncoderTrack {
        id: id.to_string(),
        kind,
        name: name.to_string(),
        muted: false,
        locked: false,
        hidden: false,
    }
}

pub fn assembled_tracks(has_frames: bool, has_narration: bool) -> Vec<EncoderTrack> {
    let mut tracks = Vec::new();
    if has_frames {
        tracks.push(track(TITLE_TRACK, EncoderTrackKind::Video, "Video 2"));
        tracks.push(track(PICTURE_TRACK, EncoderTrackKind::Video, "Video 1"));
    }
    if has_narration {
        tracks.push(track(NARRATION_TRACK, EncoderTrackKind::Audio, "Audio 1"));
    }
    tracks
}

pub fn assemble_file(input: &AssembleInput<'_>) -> EncoderFile {
    let durations = frame_durations(
        input.frame_media_ids.len(),
        input.narration.map(|(_, duration)| duration),
    );
    let mut clips = Vec::with_capacity(durations.len() + 2);
    let mut cursor = 0;
    for (media_id, duration) in input.frame_media_ids.iter().zip(durations) {
        clips.push(picture_clip(clips.len() + 1, media_id, cursor, duration));
        cursor += duration;
    }
    if !input.frame_media_ids.is_empty() {
        let mut title = clip(clips.len() + 1, TITLE_TRACK, MAIN_TITLE_MEDIA, 0, TITLE_MS);
        title.transition = EncoderTransition::Fade;
        title.transition_ms = TITLE_FADE_MS;
        title.text = input.unit_title.to_string();
        clips.push(title);
    }
    if let Some((media_id, duration)) = input.narration {
        let mut voice = clip(clips.len() + 1, NARRATION_TRACK, media_id, 0, duration);
        voice.volume = FULL_LEVEL;
        clips.push(voice);
    }
    EncoderFile {
        schema: ENCODER_SCHEMA,
        sequence: EncoderSequence::default(),
        tracks: assembled_tracks(!input.frame_media_ids.is_empty(), input.narration.is_some()),
        clips,
        updated_at: input.updated_at.clone(),
    }
}
