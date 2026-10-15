use crate::features::postproduction::exporter::models::EXPORTER_SCHEMA;
use crate::features::postproduction::exporter::models::ExporterClip;
use crate::features::postproduction::exporter::models::ExporterFile;
use crate::features::postproduction::exporter::models::ExporterFit;
use crate::features::postproduction::exporter::models::ExporterMotion;
use crate::features::postproduction::exporter::models::ExporterSequence;
use crate::features::postproduction::exporter::models::ExporterTrack;
use crate::features::postproduction::exporter::models::ExporterTrackKind;
use crate::features::postproduction::exporter::models::ExporterTransition;
use crate::features::postproduction::exporter::models::NORMAL_SPEED;

pub const PICTURE_TRACK: &str = "v1";
pub const TITLE_TRACK: &str = "v2";
pub const NARRATION_TRACK: &str = "a1";
pub const MAIN_TITLE_MEDIA: &str = "title:main";

pub const TITLE_MS: i64 = 3000;
pub const DISSOLVE_MS: i64 = 500;
pub const OPENING_FADE_MS: i64 = 800;
pub const TITLE_FADE_MS: i64 = 500;
pub const FULL_LEVEL: f64 = 100.0;

pub struct AssembleSource {
    pub media_id: String,
    pub duration_ms: i64,
}

pub struct AssembleSegment {
    pub title: String,
    pub story: Option<AssembleSource>,
    pub narration: Option<AssembleSource>,
}

impl AssembleSegment {
    fn duration_ms(&self) -> i64 {
        duration_of(self.story.as_ref()).max(duration_of(self.narration.as_ref()))
    }
}

fn duration_of(source: Option<&AssembleSource>) -> i64 {
    source.map_or(0, |source| source.duration_ms)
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
        speed: NORMAL_SPEED,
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

fn picture_clip(number: usize, story: &AssembleSource, start_ms: i64) -> ExporterClip {
    let mut picture = clip(
        number,
        PICTURE_TRACK,
        &story.media_id,
        start_ms,
        story.duration_ms,
    );
    picture.motion = ExporterMotion::ZoomIn;
    picture.transition = ExporterTransition::Fade;
    picture.transition_ms = OPENING_FADE_MS;
    picture
}

fn title_clip(number: usize, text: &str, start_ms: i64, duration_ms: i64) -> ExporterClip {
    let mut title = clip(number, TITLE_TRACK, MAIN_TITLE_MEDIA, start_ms, duration_ms);
    title.transition = ExporterTransition::Fade;
    title.transition_ms = TITLE_FADE_MS;
    title.text = text.to_string();
    title
}

fn voice_clip(number: usize, narration: &AssembleSource, start_ms: i64) -> ExporterClip {
    let mut voice = clip(
        number,
        NARRATION_TRACK,
        &narration.media_id,
        start_ms,
        narration.duration_ms,
    );
    voice.volume = FULL_LEVEL;
    voice
}

fn push_segment(clips: &mut Vec<ExporterClip>, segment: &AssembleSegment, start_ms: i64) {
    if let Some(story) = &segment.story {
        let title_ms = TITLE_MS.min(story.duration_ms);
        clips.push(picture_clip(clips.len() + 1, story, start_ms));
        clips.push(title_clip(
            clips.len() + 1,
            &segment.title,
            start_ms,
            title_ms,
        ));
    }
    if let Some(narration) = &segment.narration {
        clips.push(voice_clip(clips.len() + 1, narration, start_ms));
    }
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

pub fn assemble_file(segments: &[AssembleSegment], updated_at: String) -> ExporterFile {
    let mut clips = Vec::with_capacity(segments.len() * 3);
    let mut start_ms = 0;
    for segment in segments {
        push_segment(&mut clips, segment, start_ms);
        start_ms += segment.duration_ms();
    }
    ExporterFile {
        schema: EXPORTER_SCHEMA,
        sequence: ExporterSequence::default(),
        tracks: assembled_tracks(
            segments.iter().any(|segment| segment.story.is_some()),
            segments.iter().any(|segment| segment.narration.is_some()),
        ),
        clips,
        updated_at,
    }
}
