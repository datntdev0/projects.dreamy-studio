use crate::features::project::files::read_json;
use crate::features::project::files::write_json;
use crate::features::storyboard::models::BoardFile;
use crate::features::storyboard::models::HifiFile;
use crate::features::storyboard::models::SheetState;
use crate::features::storyboard::models::StoryboardScene;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use std::collections::HashMap;
use std::collections::HashSet;
use std::fs;
use std::io::ErrorKind;
use std::path::Path;
use std::path::PathBuf;

const STORYBOARD_DIR: &str = "storyboard";
const BOARD_FILE: &str = "board.json";
const HIFI_FILE: &str = "hifi.json";
const HIFI_DIR: &str = "hifi";
const SHEETS_DIR: &str = "sheets";
const FRAMES_DIR: &str = "frames";
const SHEET_EXTENSION: &str = "png";
const REFERENCES_DIR: &str = "references";
const REFERENCE_IMAGES: [(&str, &[u8]); 2] = [
    ("grid.png", include_bytes!("references/grid.png")),
    ("figure.png", include_bytes!("references/figure.png")),
];

struct SceneFiles {
    sheets: HashSet<String>,
    frames: HashSet<String>,
}

#[derive(Debug, Clone)]
pub struct StoryboardFiles {
    dir: PathBuf,
}

impl StoryboardFiles {
    pub fn new(project_dir: &Path) -> Self {
        Self {
            dir: project_dir.join(STORYBOARD_DIR),
        }
    }

    pub fn read_board(&self) -> AppResult<BoardFile> {
        Ok(read_json(&self.dir.join(BOARD_FILE))?.unwrap_or_default())
    }

    pub fn write_board(&self, board: &BoardFile) -> AppResult<()> {
        write_json(&self.dir.join(BOARD_FILE), board)
    }

    pub fn read_hifi(&self) -> AppResult<HifiFile> {
        Ok(read_json(&self.dir.join(HIFI_FILE))?.unwrap_or_default())
    }

    pub fn write_hifi(&self, hifi: &HifiFile) -> AppResult<()> {
        write_json(&self.dir.join(HIFI_FILE), hifi)
    }

    pub fn hifi_path(&self, scene_id: &str, index: u32, generated_at: i64) -> AppResult<PathBuf> {
        let dir = self
            .dir
            .join(HIFI_DIR)
            .join(scene_id)
            .join(index.to_string());
        fs::create_dir_all(&dir)?;
        Ok(dir.join(format!("{generated_at}.{SHEET_EXTENSION}")))
    }

    pub fn sheet_path(&self, scene_id: &str, generated_at: i64) -> AppResult<PathBuf> {
        let dir = self.dir.join(SHEETS_DIR).join(scene_id);
        fs::create_dir_all(&dir)?;
        Ok(dir.join(format!("{generated_at}.{SHEET_EXTENSION}")))
    }

    pub fn frames_dir(&self, scene_id: &str, generated_at: i64) -> AppResult<PathBuf> {
        let dir = self
            .dir
            .join(FRAMES_DIR)
            .join(scene_id)
            .join(generated_at.to_string());
        fs::create_dir_all(&dir)?;
        Ok(dir)
    }

    pub fn reference_images(&self) -> AppResult<Vec<PathBuf>> {
        let dir = self.dir.join(REFERENCES_DIR);
        fs::create_dir_all(&dir)?;
        let mut paths = Vec::with_capacity(REFERENCE_IMAGES.len());
        for (name, bytes) in REFERENCE_IMAGES {
            paths.push(write_reference(&dir.join(name), bytes)?);
        }
        Ok(paths)
    }

    pub fn require_sheet(&self, path: &str) -> AppResult<PathBuf> {
        let root = fs::canonicalize(&self.dir).map_err(|_| missing_sheet(path))?;
        match fs::canonicalize(path) {
            Ok(file) if file.starts_with(&root) && file.is_file() => Ok(file),
            _ => Err(missing_sheet(path)),
        }
    }

    pub fn prune(&self, board: &BoardFile, rendering: &HashSet<String>) -> AppResult<()> {
        let keep: HashMap<&str, SceneFiles> = board
            .chapters
            .values()
            .flatten()
            .map(|scene| (scene.id.as_str(), scene_files(scene)))
            .collect();
        prune_scenes(&self.dir.join(SHEETS_DIR), &keep, rendering, listed_sheets)?;
        prune_scenes(&self.dir.join(FRAMES_DIR), &keep, rendering, listed_frames)
    }
}

fn write_reference(path: &Path, bytes: &[u8]) -> AppResult<PathBuf> {
    let current = fs::metadata(path).map(|meta| meta.len()).ok();
    if current != Some(bytes.len() as u64) {
        fs::write(path, bytes)?;
    }
    Ok(path.to_path_buf())
}

fn missing_sheet(path: &str) -> AppError {
    AppError::invalid(format!("storyboard sheet {path} is missing"))
}

fn listed_sheets(files: &SceneFiles) -> &HashSet<String> {
    &files.sheets
}

fn listed_frames(files: &SceneFiles) -> &HashSet<String> {
    &files.frames
}

fn prune_scenes(
    dir: &Path,
    keep: &HashMap<&str, SceneFiles>,
    rendering: &HashSet<String>,
    listed: fn(&SceneFiles) -> &HashSet<String>,
) -> AppResult<()> {
    for (name, path) in child_entries(dir)? {
        match keep.get(name.as_str()) {
            Some(_) if rendering.contains(&name) => {}
            Some(files) => remove_unlisted(&path, listed(files))?,
            None => remove_path(&path)?,
        }
    }
    Ok(())
}

pub fn rendering_scenes<'a>(scenes: impl Iterator<Item = &'a StoryboardScene>) -> HashSet<String> {
    scenes
        .filter(|scene| scene.sheet.state == SheetState::Rendering)
        .map(|scene| scene.id.clone())
        .collect()
}

fn scene_files(scene: &StoryboardScene) -> SceneFiles {
    let sheets = scene
        .sheet
        .path
        .as_deref()
        .and_then(file_name)
        .into_iter()
        .collect();
    let frames = scene
        .frames
        .iter()
        .filter_map(|frame| Path::new(&frame.path).parent())
        .filter_map(|dir| dir.file_name())
        .filter_map(|name| name.to_str())
        .map(str::to_string)
        .collect();
    SceneFiles { sheets, frames }
}

fn file_name(path: &str) -> Option<String> {
    Path::new(path)
        .file_name()
        .and_then(|name| name.to_str())
        .map(str::to_string)
}

fn child_entries(dir: &Path) -> AppResult<Vec<(String, PathBuf)>> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error.into()),
    };
    let mut children = Vec::new();
    for entry in entries {
        let entry = entry?;
        if let Some(name) = entry.file_name().to_str() {
            children.push((name.to_string(), entry.path()));
        }
    }
    Ok(children)
}

fn remove_unlisted(dir: &Path, keep: &HashSet<String>) -> AppResult<()> {
    for (name, path) in child_entries(dir)? {
        if !keep.contains(&name) {
            remove_path(&path)?;
        }
    }
    Ok(())
}

fn remove_path(path: &Path) -> AppResult<()> {
    let result = if path.is_dir() {
        fs::remove_dir_all(path)
    } else {
        fs::remove_file(path)
    };
    match result {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.into()),
    }
}
