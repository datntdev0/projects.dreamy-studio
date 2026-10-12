use crate::features::postproduction::exporter::models::EXPORTER_SCHEMA;
use crate::features::postproduction::exporter::models::ExporterClip;
use crate::features::postproduction::exporter::models::ExporterFile;
use crate::features::postproduction::exporter::models::ExporterFit;
use crate::features::postproduction::exporter::models::ExporterMotion;
use crate::features::postproduction::exporter::models::ExporterSequence;
use crate::features::postproduction::exporter::models::ExporterTrack;
use crate::features::postproduction::exporter::models::ExporterTrackKind;
use crate::features::postproduction::exporter::models::ExporterTransition;

pub const PICTURE_TRACK: &str = "v1";
pub const TITLE_TRACK: &str = "v2";
pub const NARRATION_TRACK: &str = "a1";
pub const MAIN_TITLE_MEDIA: &str = "title:main";

pub const TITLE_MS: i64 = 3000;
pub const DISSOLVE_MS: i64 = 500;
pub const OPENING_FADE_MS: i64 = 800;
pub const TITLE_FADE_MS: i64 = 500;
pub const FULL_LEVEL: f64 = 100.0;

pub struct AssembleInput<'a> {
    pub unit_title: &'a str,
    pub story: Option<(&'a str, i64)>,
    pub narration: Option<(&'a str, i64)>,
    pub updated_at: String,
}

pub fn clip(
    number: usize,
    track_id: &str,
    media_id: &str,
    start_ms: i64,
    duration_ms: i64,
) -> ExporterClip {
    ExporterClip {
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
        fit: ExporterFit::Cover,
        motion: ExporterMotion::None,
        transition: ExporterTransition::Cut,
        transition_ms: DISSOLVE_MS,
        text: String::new(),
        spectrum: None,
    }
}

fn picture_clip(number: usize, media_id: &str, duration_ms: i64) -> ExporterClip {
    let mut picture = clip(number, PICTURE_TRACK, media_id, 0, duration_ms);
    picture.motion = ExporterMotion::ZoomIn;
    picture.transition = ExporterTransition::Fade;
    picture.transition_ms = OPENING_FADE_MS;
    picture
}

pub fn track(id: &str, kind: ExporterTrackKind, name: &str) -> ExporterTrack {
    ExporterTrack {
        id: id.to_string(),
        kind,
        name: name.to_string(),
        muted: false,
        locked: false,
        hidden: false,
    }
}

pub fn assembled_tracks(has_frames: bool, has_narration: bool) -> Vec<ExporterTrack> {
    let mut tracks = Vec::new();
    if has_frames {
        tracks.push(track(TITLE_TRACK, ExporterTrackKind::Video, "Video 2"));
        tracks.push(track(PICTURE_TRACK, ExporterTrackKind::Video, "Video 1"));
    }
    if has_narration {
        tracks.push(track(NARRATION_TRACK, ExporterTrackKind::Audio, "Audio 1"));
    }
    tracks
}

pub fn assemble_file(input: &AssembleInput<'_>) -> ExporterFile {
    let mut clips = Vec::with_capacity(3);
    if let Some((media_id, duration)) = input.story {
        clips.push(picture_clip(clips.len() + 1, media_id, duration));
        let mut title = clip(clips.len() + 1, TITLE_TRACK, MAIN_TITLE_MEDIA, 0, TITLE_MS);
        title.transition = ExporterTransition::Fade;
        title.transition_ms = TITLE_FADE_MS;
        title.text = input.unit_title.to_string();
        clips.push(title);
    }
    if let Some((media_id, duration)) = input.narration {
        let mut voice = clip(clips.len() + 1, NARRATION_TRACK, media_id, 0, duration);
        voice.volume = FULL_LEVEL;
        clips.push(voice);
    }
    ExporterFile {
        schema: EXPORTER_SCHEMA,
        sequence: ExporterSequence::default(),
        tracks: assembled_tracks(input.story.is_some(), input.narration.is_some()),
        clips,
        updated_at: input.updated_at.clone(),
    }
}
