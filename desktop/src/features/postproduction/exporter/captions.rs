use crate::features::postproduction::exporter::models::ExporterClip;
use crate::features::postproduction::exporter::models::ExporterTrack;
use crate::features::postproduction::exporter::service::ResolvedMedia;
use crate::features::postproduction::exporter::timeline::Placement;
use crate::features::postproduction::exporter::timeline::RenderRange;
use crate::features::postproduction::exporter::timeline::audible_tracks;
use crate::features::production::audiobook::subtitles::Cue;
use crate::features::production::audiobook::subtitles::parse_srt;
use std::collections::HashMap;
use std::fs;

const MILLIS: f64 = 1000.0;

pub fn timeline_cues(
    tracks: &[ExporterTrack],
    clips: &[ExporterClip],
    cues_by_media: &HashMap<String, Vec<Cue>>,
    range: &RenderRange,
) -> Vec<Cue> {
    let audible = audible_tracks(tracks);
    let mut cues = Vec::new();
    for clip in clips {
        let cues_of_media = cues_by_media.get(&clip.media_id);
        let placed = range.place(clip);
        if let (Some(source), Some(place), true) = (
            cues_of_media,
            placed,
            audible.contains(clip.track_id.as_str()),
        ) {
            cues.extend(clip_cues(source, &place));
        }
    }
    cues.sort_by(|left, right| left.start.total_cmp(&right.start));
    cues
}

pub fn media_cues(media: &HashMap<String, ResolvedMedia>) -> HashMap<String, Vec<Cue>> {
    media
        .iter()
        .filter_map(|(id, item)| {
            let text = fs::read_to_string(item.subtitles.as_ref()?).ok()?;
            Some((id.clone(), parse_srt(&text)))
        })
        .collect()
}

fn clip_cues(source: &[Cue], place: &Placement) -> Vec<Cue> {
    let window_start = place.in_ms as f64;
    let window_end = window_start + place.duration_ms as f64;
    let origin = place.start_ms as f64;
    source
        .iter()
        .filter_map(|cue| {
            let start = (cue.start * MILLIS).max(window_start);
            let end = (cue.end * MILLIS).min(window_end);
            (end > start).then(|| Cue {
                start: (origin + start - window_start) / MILLIS,
                end: (origin + end - window_start) / MILLIS,
                text: cue.text.clone(),
            })
        })
        .collect()
}
