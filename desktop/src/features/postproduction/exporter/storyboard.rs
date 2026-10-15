use crate::features::postproduction::exporter::assemble::DISSOLVE_MS;
use crate::features::postproduction::exporter::catalog::STORYBOOK_PREFIX;
use crate::features::postproduction::exporter::catalog::UnitInfo;
use crate::features::postproduction::exporter::catalog::image_size;
use crate::features::postproduction::exporter::models::ExporterClip;
use crate::features::postproduction::exporter::models::ExporterMedia;
use crate::features::postproduction::exporter::models::ExporterMediaKind;
use crate::features::postproduction::exporter::models::ExporterMediaSource;
use crate::features::postproduction::exporter::models::ExporterTransition;
use crate::features::postproduction::exporter::repeat::push_repeats;
use crate::features::postproduction::exporter::service::ResolvedMedia;
use crate::features::production::storybook::files::StorybookFiles;
use crate::features::production::storybook::models::Beat;
use crate::features::production::storybook::rules::has_image;
use crate::models::error::AppResult;
use std::collections::HashMap;
use std::path::Path;
use std::path::PathBuf;

const SHOT_SEPARATOR: char = '#';

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StoryShot {
    pub beat_no: u32,
    pub start_ms: i64,
    pub end_ms: i64,
    pub path: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StoryReel {
    pub unit: UnitInfo,
    pub shots: Vec<StoryShot>,
    pub total_ms: i64,
}

impl StoryReel {
    pub fn media_id(&self) -> String {
        format!("{STORYBOOK_PREFIX}{}", self.unit.id)
    }
}

pub struct ExpandedTimeline {
    pub clips: Vec<ExporterClip>,
    pub media: HashMap<String, ResolvedMedia>,
}

fn story_shot(beat: &Beat) -> Option<StoryShot> {
    if beat.end_ms <= beat.start_ms || !has_image(beat) {
        return None;
    }
    Some(StoryShot {
        beat_no: beat.no,
        start_ms: beat.start_ms,
        end_ms: beat.end_ms,
        path: PathBuf::from(beat.image.as_ref()?),
    })
}

pub fn story_reels(dir: &Path, units: &[UnitInfo]) -> AppResult<Vec<StoryReel>> {
    let files = StorybookFiles::new(dir);
    let mut reels = Vec::new();
    for unit in units {
        let sheet = files.read_sheet(&unit.id)?.unwrap_or_default();
        let shots: Vec<StoryShot> = sheet.beats.iter().filter_map(story_shot).collect();
        let Some(last) = shots.last() else {
            continue;
        };
        reels.push(StoryReel {
            total_ms: sheet.total_ms.max(last.end_ms),
            unit: unit.clone(),
            shots,
        });
    }
    Ok(reels)
}

fn inner_transition(transition: ExporterTransition) -> ExporterTransition {
    if transition == ExporterTransition::Cut {
        ExporterTransition::Cut
    } else {
        ExporterTransition::Dissolve
    }
}

fn shot_clip(clip: &ExporterClip, shot: &StoryShot, opening: bool) -> Option<ExporterClip> {
    let from = shot.start_ms.max(clip.in_ms);
    let to = shot.end_ms.min(clip.in_ms + clip.duration_ms);
    if to <= from {
        return None;
    }
    let mut part = clip.clone();
    part.id = format!("{}{SHOT_SEPARATOR}{}", clip.id, shot.beat_no);
    part.media_id = shot_media_id(&clip.media_id, shot);
    part.start_ms = clip.start_ms + from - clip.in_ms;
    part.in_ms = 0;
    part.duration_ms = to - from;
    if !opening {
        part.transition = inner_transition(clip.transition);
        part.transition_ms = DISSOLVE_MS;
    }
    Some(part)
}

fn shot_media_id(reel_id: &str, shot: &StoryShot) -> String {
    format!("{reel_id}{SHOT_SEPARATOR}{}", shot.beat_no)
}

fn shot_media(reel: &ResolvedMedia, shot: &StoryShot) -> ResolvedMedia {
    let mut media = ExporterMedia::new(
        shot_media_id(&reel.media.id, shot),
        ExporterMediaKind::Image,
        ExporterMediaSource::Storybook,
        reel.media.reference.clone(),
        format!("{} · Beat {}", reel.media.name, shot.beat_no),
    );
    let size = image_size(&shot.path);
    media.width = size.map(|(width, _)| width);
    media.height = size.map(|(_, height)| height);
    ResolvedMedia {
        media,
        file: Some(shot.path.clone()),
        subtitles: None,
        shots: Vec::new(),
    }
}

fn push_shots(expanded: &mut ExpandedTimeline, clip: &ExporterClip, reel: &ResolvedMedia) {
    let mut opening = true;
    for shot in &reel.shots {
        let Some(part) = shot_clip(clip, shot, opening) else {
            continue;
        };
        opening = false;
        expanded
            .media
            .entry(part.media_id.clone())
            .or_insert_with(|| shot_media(reel, shot));
        expanded.clips.push(part);
    }
}

pub fn expand_reels(
    clips: &[ExporterClip],
    media: &HashMap<String, ResolvedMedia>,
) -> ExpandedTimeline {
    let mut expanded = ExpandedTimeline {
        clips: Vec::with_capacity(clips.len()),
        media: media.clone(),
    };
    for clip in clips {
        match media
            .get(&clip.media_id)
            .filter(|reel| !reel.shots.is_empty())
        {
            Some(reel) => push_shots(&mut expanded, clip, reel),
            None => push_repeats(&mut expanded.clips, clip, media.get(&clip.media_id)),
        }
    }
    expanded
}
