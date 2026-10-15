use crate::features::postproduction::exporter::models::ExporterClip;
use crate::features::postproduction::exporter::models::ExporterMediaKind;
use crate::features::postproduction::exporter::models::ExporterTransition;
use crate::features::postproduction::exporter::service::ResolvedMedia;

const REPEAT_SEPARATOR: char = '~';
const REPEAT_MIN_MS: f64 = 100.0;

fn is_repeatable(media: &ResolvedMedia) -> bool {
    media.media.kind == ExporterMediaKind::Video && !media.media.missing
}

fn repeat_length_ms(clip: &ExporterClip, media: &ResolvedMedia) -> Option<f64> {
    let available = (media.media.duration_ms - clip.in_ms) as f64;
    let length = available / clip.speed;
    let spill = clip.duration_ms as f64 > length;
    (spill && length >= REPEAT_MIN_MS).then_some(length)
}

fn repeat_clip(clip: &ExporterClip, index: usize, from_ms: i64, to_ms: i64) -> ExporterClip {
    let mut part = clip.clone();
    part.start_ms = clip.start_ms + from_ms;
    part.duration_ms = to_ms - from_ms;
    if index > 0 {
        part.id = format!("{}{REPEAT_SEPARATOR}{index}", clip.id);
        part.transition = ExporterTransition::Cut;
    }
    part
}

pub fn loops_natively(clip: &ExporterClip, media: &ResolvedMedia) -> bool {
    clip.in_ms == 0 && is_repeatable(media) && repeat_length_ms(clip, media).is_some()
}

pub fn push_repeats(
    clips: &mut Vec<ExporterClip>,
    clip: &ExporterClip,
    media: Option<&ResolvedMedia>,
) {
    let length = media
        .filter(|media| is_repeatable(media) && !loops_natively(clip, media))
        .and_then(|media| repeat_length_ms(clip, media));
    let Some(length) = length else {
        clips.push(clip.clone());
        return;
    };
    let mut index = 0;
    loop {
        let from = (index as f64 * length).round() as i64;
        if from >= clip.duration_ms {
            break;
        }
        let to = (((index + 1) as f64 * length).round() as i64).min(clip.duration_ms);
        clips.push(repeat_clip(clip, index, from, to));
        index += 1;
    }
}
