use crate::features::postproduction::exporter::exports::export_stem;
use crate::features::postproduction::exporter::exports::numbered_stem;
use crate::features::postproduction::exporter::models::ExporterClip;
use crate::features::postproduction::exporter::models::ExporterMediaKind;
use crate::features::postproduction::exporter::service::ResolvedMedia;
use crate::models::error::AppResult;
use std::collections::HashMap;
use std::collections::HashSet;
use std::fs;
use std::io;
use std::path::Path;
use std::path::PathBuf;

const VIDEO_DIR: &str = "video";
const IMAGE_DIR: &str = "images";
const AUDIO_DIR: &str = "audio";
const SUBTITLE_DIR: &str = "subtitles";
const ASSET_FALLBACK: &str = "asset";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RawAsset {
    pub source: PathBuf,
    pub target: PathBuf,
}

impl RawAsset {
    pub fn copy_into(&self, folder: &Path) -> io::Result<u64> {
        let target = folder.join(&self.target);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::copy(&self.source, target)
    }
}

pub fn raw_assets(clips: &[ExporterClip], media: &HashMap<String, ResolvedMedia>) -> Vec<RawAsset> {
    let mut ordered: Vec<&ExporterClip> = clips.iter().collect();
    ordered.sort_by_key(|clip| clip.start_ms);
    let mut seen = HashSet::new();
    let mut assets = Vec::new();
    ordered
        .into_iter()
        .filter(|clip| seen.insert(clip.media_id.as_str()))
        .filter_map(|clip| media.get(&clip.media_id))
        .filter(|item| has_files(item))
        .enumerate()
        .for_each(|(index, item)| push_assets(&mut assets, index + 1, item));
    assets
}

pub fn reserve_folder(dir: &Path, file_name: &str) -> AppResult<PathBuf> {
    let wanted = export_stem(file_name)?;
    let folder = (1..)
        .map(|attempt| dir.join(numbered_stem(&wanted, attempt)))
        .find(|folder| !folder.exists())
        .unwrap_or_else(|| dir.join(&wanted));
    fs::create_dir_all(&folder)?;
    Ok(folder)
}

fn has_files(item: &ResolvedMedia) -> bool {
    item.file.is_some() || !item.shots.is_empty()
}

fn push_assets(assets: &mut Vec<RawAsset>, number: usize, item: &ResolvedMedia) {
    let name = asset_name(number, &item.media.name);
    for shot in &item.shots {
        let target = Path::new(IMAGE_DIR)
            .join(&name)
            .join(format!("{:03}", shot.beat_no));
        assets.push(asset(&shot.path, target));
    }
    if let Some(file) = &item.file {
        assets.push(asset(
            file,
            Path::new(folder_of(item.media.kind)).join(&name),
        ));
    }
    if let Some(subtitles) = &item.subtitles {
        assets.push(asset(subtitles, Path::new(SUBTITLE_DIR).join(&name)));
    }
}

fn asset(source: &Path, target: PathBuf) -> RawAsset {
    let mut target = target.into_os_string();
    if let Some(extension) = source.extension() {
        target.push(".");
        target.push(extension);
    }
    RawAsset {
        source: source.to_path_buf(),
        target: PathBuf::from(target),
    }
}

fn asset_name(number: usize, name: &str) -> String {
    let stem = export_stem(name).unwrap_or_else(|_| ASSET_FALLBACK.to_string());
    format!("{number:03} {stem}")
}

fn folder_of(kind: ExporterMediaKind) -> &'static str {
    match kind {
        ExporterMediaKind::Audio => AUDIO_DIR,
        ExporterMediaKind::Image => IMAGE_DIR,
        _ => VIDEO_DIR,
    }
}
