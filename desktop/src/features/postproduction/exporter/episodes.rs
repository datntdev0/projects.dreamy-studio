use crate::features::postproduction::exporter::files::ExporterFiles;
use crate::features::postproduction::exporter::models::EpisodesFile;
use crate::features::postproduction::exporter::models::ExporterEpisode;
use crate::features::postproduction::exporter::models::ExporterEpisodeBook;
use crate::features::postproduction::exporter::models::ExporterEpisodeMode;
use crate::features::postproduction::exporter::models::ExporterEpisodePlan;
use crate::features::postproduction::exporter::models::ExporterEpisodeSummary;
use crate::features::postproduction::exporter::models::ExporterFile;
use crate::features::postproduction::exporter::models::MAIN_EPISODE;
use crate::features::postproduction::exporter::timeline::timeline_end_ms;
use crate::features::preproduction::scripting::files::is_safe_id;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use std::collections::HashSet;

const EPISODE_ID_PREFIX: &str = "ep";

pub fn episode_book(files: &ExporterFiles, file: &EpisodesFile) -> AppResult<ExporterEpisodeBook> {
    let episodes = if file.plan.mode == ExporterEpisodeMode::Single {
        vec![summary_of(main_episode(), files.read_timeline()?)]
    } else {
        let mut ordered: Vec<&ExporterEpisode> = file.episodes.iter().collect();
        ordered.sort_by_key(|episode| episode.no);
        ordered
            .into_iter()
            .map(|episode| stored_summary(files, episode))
            .collect::<AppResult<_>>()?
    };
    Ok(ExporterEpisodeBook {
        plan: file.plan.clone(),
        episodes,
    })
}

pub fn has_any_timeline(files: &ExporterFiles, file: &EpisodesFile) -> AppResult<bool> {
    if files.read_timeline()?.is_some() {
        return Ok(true);
    }
    Ok(file
        .episodes
        .iter()
        .any(|episode| files.has_episode_timeline(&episode.id)))
}

pub fn last_episode_id(stored: &EpisodesFile, planned: &[ExporterEpisode]) -> u32 {
    stored
        .last_id
        .max(highest_number(&stored.episodes))
        .max(highest_number(planned))
}

pub fn planned_episodes(
    plan: &ExporterEpisodePlan,
    episodes: Vec<ExporterEpisode>,
    stored: &EpisodesFile,
    known_units: &HashSet<&str>,
) -> AppResult<Vec<ExporterEpisode>> {
    if plan.mode == ExporterEpisodeMode::Single {
        return Ok(Vec::new());
    }
    if plan.size < 1 {
        return Err(AppError::invalid("the episode size must be at least 1"));
    }
    require_valid_episodes(&episodes, known_units)?;
    let mut planned: Vec<ExporterEpisode> = episodes
        .into_iter()
        .enumerate()
        .map(|(index, episode)| numbered(index, episode))
        .collect();
    assign_ids(&mut planned, stored);
    Ok(planned)
}

pub fn prune_timelines(
    files: &ExporterFiles,
    stored: &[ExporterEpisode],
    file: &EpisodesFile,
) -> AppResult<()> {
    if file.plan.mode == ExporterEpisodeMode::Single {
        return files.remove_episode_timelines();
    }
    let kept: HashSet<&str> = file
        .episodes
        .iter()
        .map(|episode| episode.id.as_str())
        .collect();
    stored
        .iter()
        .filter(|episode| !kept.contains(episode.id.as_str()) && is_safe_id(&episode.id))
        .try_for_each(|episode| files.remove_episode_timeline(&episode.id))
}

fn assign_ids(episodes: &mut [ExporterEpisode], file: &EpisodesFile) {
    let stored = file.episodes.as_slice();
    let mut used = HashSet::new();
    let mut ids: Vec<Option<String>> = episodes
        .iter()
        .map(|episode| kept_id(episode, stored, &mut used))
        .collect();
    for (slot, episode) in ids.iter_mut().zip(episodes.iter()) {
        if slot.is_none() {
            *slot = matching_id(episode, stored, &mut used);
        }
    }
    let mut next = file.last_id.max(highest_number(stored));
    for (episode, slot) in episodes.iter_mut().zip(ids) {
        episode.id = slot.unwrap_or_else(|| fresh_id(&mut next, &mut used));
    }
}

fn episode_number(id: &str) -> Option<u32> {
    let digits = id.strip_prefix(EPISODE_ID_PREFIX)?;
    if digits.is_empty() || !digits.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    digits.parse().ok()
}

fn fresh_id(next: &mut u32, used: &mut HashSet<String>) -> String {
    loop {
        *next += 1;
        let id = format!("{EPISODE_ID_PREFIX}{next:04}");
        if used.insert(id.clone()) {
            return id;
        }
    }
}

fn highest_number(stored: &[ExporterEpisode]) -> u32 {
    stored
        .iter()
        .filter_map(|episode| episode_number(&episode.id))
        .max()
        .unwrap_or(0)
}

fn kept_id(
    episode: &ExporterEpisode,
    stored: &[ExporterEpisode],
    used: &mut HashSet<String>,
) -> Option<String> {
    let known = stored.iter().any(|entry| entry.id == episode.id);
    if episode.id.is_empty() || !known || !used.insert(episode.id.clone()) {
        return None;
    }
    Some(episode.id.clone())
}

fn main_episode() -> ExporterEpisode {
    ExporterEpisode {
        id: MAIN_EPISODE.to_string(),
        no: 1,
        ..ExporterEpisode::default()
    }
}

fn matching_id(
    episode: &ExporterEpisode,
    stored: &[ExporterEpisode],
    used: &mut HashSet<String>,
) -> Option<String> {
    let entry = stored
        .iter()
        .find(|entry| entry.unit_ids == episode.unit_ids && !used.contains(&entry.id))?;
    used.insert(entry.id.clone());
    Some(entry.id.clone())
}

fn numbered(index: usize, mut episode: ExporterEpisode) -> ExporterEpisode {
    episode.no = index as u32 + 1;
    episode.title = episode.title.trim().to_string();
    episode
}

fn require_episode_unit<'a>(
    unit_id: &'a str,
    known_units: &HashSet<&str>,
    seen: &mut HashSet<&'a str>,
) -> AppResult<()> {
    if !known_units.contains(unit_id) {
        return Err(AppError::not_found(format!(
            "unit {unit_id} does not exist"
        )));
    }
    if !seen.insert(unit_id) {
        return Err(AppError::invalid(format!(
            "unit {unit_id} belongs to more than one episode"
        )));
    }
    Ok(())
}

fn require_valid_episodes(
    episodes: &[ExporterEpisode],
    known_units: &HashSet<&str>,
) -> AppResult<()> {
    if episodes.is_empty() {
        return Err(AppError::invalid("add at least one episode"));
    }
    let mut seen = HashSet::new();
    for (index, episode) in episodes.iter().enumerate() {
        if episode.unit_ids.is_empty() {
            return Err(AppError::invalid(format!(
                "episode {} has no units",
                index + 1
            )));
        }
        for unit_id in &episode.unit_ids {
            require_episode_unit(unit_id, known_units, &mut seen)?;
        }
    }
    Ok(())
}

fn stored_summary(
    files: &ExporterFiles,
    episode: &ExporterEpisode,
) -> AppResult<ExporterEpisodeSummary> {
    Ok(summary_of(
        episode.clone(),
        files.read_episode_timeline(&episode.id)?,
    ))
}

fn summary_of(episode: ExporterEpisode, timeline: Option<ExporterFile>) -> ExporterEpisodeSummary {
    ExporterEpisodeSummary {
        id: episode.id,
        no: episode.no,
        title: episode.title,
        unit_ids: episode.unit_ids,
        assembled: timeline.is_some(),
        duration_ms: timeline
            .as_ref()
            .map_or(0, |file| timeline_end_ms(&file.clips)),
        updated_at: timeline.map(|file| file.updated_at).unwrap_or_default(),
    }
}
