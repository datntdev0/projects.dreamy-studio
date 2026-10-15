use crate::features::postproduction::exporter::models::ExportSettings;
use crate::features::postproduction::exporter::models::ExporterClip;
use crate::features::postproduction::exporter::models::ExporterRange;
use crate::features::postproduction::exporter::models::ExporterTrack;
use crate::features::postproduction::exporter::models::ExporterTrackKind;
use std::collections::HashSet;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RenderRange {
    pub start_ms: i64,
    pub end_ms: i64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Placement {
    pub start_ms: i64,
    pub in_ms: i64,
    pub duration_ms: i64,
    pub speed: f64,
}

impl Placement {
    pub fn source_ms(&self) -> i64 {
        (self.duration_ms as f64 * self.speed).round() as i64
    }
}

impl RenderRange {
    pub fn duration_ms(&self) -> i64 {
        (self.end_ms - self.start_ms).max(0)
    }

    pub fn place(&self, clip: &ExporterClip) -> Option<Placement> {
        let from = clip.start_ms.max(self.start_ms);
        let to = (clip.start_ms + clip.duration_ms).min(self.end_ms);
        (to > from).then(|| Placement {
            start_ms: from - self.start_ms,
            in_ms: clip.in_ms + ((from - clip.start_ms) as f64 * clip.speed).round() as i64,
            duration_ms: to - from,
            speed: clip.speed,
        })
    }
}

pub fn timeline_end_ms(clips: &[ExporterClip]) -> i64 {
    clips
        .iter()
        .map(|clip| clip.start_ms + clip.duration_ms)
        .max()
        .unwrap_or(0)
}

pub fn render_range(settings: &ExportSettings, clips: &[ExporterClip]) -> RenderRange {
    match settings.range {
        ExporterRange::All => RenderRange {
            start_ms: 0,
            end_ms: timeline_end_ms(clips),
        },
        ExporterRange::Marks => RenderRange {
            start_ms: settings.range_in_ms,
            end_ms: settings.range_out_ms,
        },
    }
}

pub fn audible_tracks(tracks: &[ExporterTrack]) -> HashSet<&str> {
    tracks
        .iter()
        .filter(|track| track.kind == ExporterTrackKind::Audio && !track.muted)
        .map(|track| track.id.as_str())
        .collect()
}

pub fn visible_tracks(tracks: &[ExporterTrack]) -> Vec<&ExporterTrack> {
    tracks
        .iter()
        .rev()
        .filter(|track| track.kind == ExporterTrackKind::Video && !track.hidden)
        .collect()
}
