use crate::features::postproduction::videoeditor::models::EncoderClip;
use crate::features::postproduction::videoeditor::models::EncoderExportSettings;
use crate::features::postproduction::videoeditor::models::EncoderRange;
use crate::features::postproduction::videoeditor::models::EncoderTrack;
use crate::features::postproduction::videoeditor::models::EncoderTrackKind;
use std::collections::HashSet;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RenderRange {
    pub start_ms: i64,
    pub end_ms: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Placement {
    pub start_ms: i64,
    pub in_ms: i64,
    pub duration_ms: i64,
}

impl RenderRange {
    pub fn duration_ms(&self) -> i64 {
        (self.end_ms - self.start_ms).max(0)
    }

    pub fn place(&self, clip: &EncoderClip) -> Option<Placement> {
        let from = clip.start_ms.max(self.start_ms);
        let to = (clip.start_ms + clip.duration_ms).min(self.end_ms);
        (to > from).then(|| Placement {
            start_ms: from - self.start_ms,
            in_ms: clip.in_ms + (from - clip.start_ms),
            duration_ms: to - from,
        })
    }
}

pub fn timeline_end_ms(clips: &[EncoderClip]) -> i64 {
    clips
        .iter()
        .map(|clip| clip.start_ms + clip.duration_ms)
        .max()
        .unwrap_or(0)
}

pub fn render_range(settings: &EncoderExportSettings, clips: &[EncoderClip]) -> RenderRange {
    match settings.range {
        EncoderRange::All => RenderRange {
            start_ms: 0,
            end_ms: timeline_end_ms(clips),
        },
        EncoderRange::Marks => RenderRange {
            start_ms: settings.range_in_ms,
            end_ms: settings.range_out_ms,
        },
    }
}

pub fn audible_tracks(tracks: &[EncoderTrack]) -> HashSet<&str> {
    tracks
        .iter()
        .filter(|track| track.kind == EncoderTrackKind::Audio && !track.muted)
        .map(|track| track.id.as_str())
        .collect()
}

pub fn visible_tracks(tracks: &[EncoderTrack]) -> Vec<&EncoderTrack> {
    tracks
        .iter()
        .rev()
        .filter(|track| track.kind == EncoderTrackKind::Video && !track.hidden)
        .collect()
}
