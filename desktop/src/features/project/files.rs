use crate::features::novel::files::cover_name;
use crate::features::novel::files::read_first_cover;
use crate::features::novel::files::write_atomic;
use crate::features::project::models::ProjectResult;
use crate::models::error::AppError;
use crate::models::error::AppErrorCode;
use crate::models::error::AppResult;
use crate::models::media::image::CoverKind;
use crate::models::media::image::IMAGE_EXTENSIONS;
use crate::shared::files::read_if_exists;
use crate::shared::files::remove_if_exists;
use serde::Serialize;
use serde::de::DeserializeOwned;
use std::fs;
use std::io::ErrorKind;
use std::path::Path;
use std::path::PathBuf;

pub const PROJECTS_DIR: &str = "projects";
const LEGACY_COVERS_DIR: &str = "project-covers";
const COPY_SKIPPED_PATHS: &[&str] = &[
    "exporter/cache",
    "exporter/output",
    "exporter/renders",
    "exporter/renders.json",
];
const COPY_SKIPPED_EXTENSIONS: &[&str] = &["part", "tmp"];

#[derive(Debug, Clone)]
pub struct ProjectFiles {
    root: PathBuf,
}

impl ProjectFiles {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }

    pub fn project_dir(&self, folder: &str) -> PathBuf {
        self.root.join(folder)
    }

    pub fn create_dir(&self, folder: &str) -> ProjectResult<()> {
        fs::create_dir_all(self.project_dir(folder))?;
        Ok(())
    }

    pub fn remove_dir(&self, folder: &str) -> ProjectResult<()> {
        match fs::remove_dir_all(self.project_dir(folder)) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error.into()),
        }
    }

    pub fn copy_dir(&self, from: &str, to: &str) -> ProjectResult<()> {
        let source = self.project_dir(from);
        let target = self.project_dir(to);
        let mut pending = vec![PathBuf::new()];
        while let Some(relative) = pending.pop() {
            fs::create_dir_all(target.join(&relative))?;
            for entry in read_entries(&source.join(&relative))? {
                let entry = entry?;
                let child = relative.join(entry.file_name());
                if is_copy_skipped(&child) {
                    continue;
                }
                if entry.file_type()?.is_dir() {
                    pending.push(child);
                } else {
                    fs::copy(entry.path(), target.join(&child))?;
                }
            }
        }
        Ok(())
    }

    pub fn write_cover(&self, id: i64, kind: CoverKind, bytes: &[u8]) -> ProjectResult<()> {
        fs::create_dir_all(self.cover_dir(id))?;
        write_atomic(&self.cover_path(id, kind), bytes)?;
        for other in CoverKind::ALL {
            if other != kind {
                remove_if_exists(&self.cover_path(id, other))?;
            }
        }
        self.clear_legacy_cover(id)
    }

    pub fn read_cover(&self, id: i64) -> ProjectResult<Option<(CoverKind, Vec<u8>)>> {
        self.adopt_legacy_cover(id)?;
        Ok(read_first_cover(|kind| self.cover_path(id, kind))?)
    }

    pub fn clear_cover(&self, id: i64) -> ProjectResult<()> {
        for kind in CoverKind::ALL {
            remove_if_exists(&self.cover_path(id, kind))?;
        }
        self.clear_legacy_cover(id)
    }

    pub fn count_images(&self, folder: &str) -> ProjectResult<u64> {
        let root = self.project_dir(folder);
        let mut pending = vec![root.clone()];
        let mut count = 0;
        while let Some(dir) = pending.pop() {
            for entry in read_entries(&dir)? {
                let entry = entry?;
                let path = entry.path();
                if entry.file_type()?.is_dir() {
                    pending.push(path);
                } else if is_image(&path) && !is_cover(&root, &path) {
                    count += 1;
                }
            }
        }
        Ok(count)
    }

    pub fn adopt_legacy_cover(&self, id: i64) -> ProjectResult<()> {
        let Some(kind) = CoverKind::ALL
            .into_iter()
            .find(|kind| self.legacy_cover_path(id, *kind).is_file())
        else {
            return Ok(());
        };
        if read_first_cover(|kind| self.cover_path(id, kind))?.is_none() {
            fs::create_dir_all(self.cover_dir(id))?;
            fs::rename(self.legacy_cover_path(id, kind), self.cover_path(id, kind))?;
        }
        self.clear_legacy_cover(id)
    }

    fn clear_legacy_cover(&self, id: i64) -> ProjectResult<()> {
        for kind in CoverKind::ALL {
            remove_if_exists(&self.legacy_cover_path(id, kind))?;
        }
        Ok(())
    }

    fn cover_dir(&self, id: i64) -> PathBuf {
        self.project_dir(&format!("{PROJECTS_DIR}/{id}"))
    }

    fn cover_path(&self, id: i64, kind: CoverKind) -> PathBuf {
        self.cover_dir(id).join(cover_name(kind))
    }

    fn legacy_cover_path(&self, id: i64, kind: CoverKind) -> PathBuf {
        self.root
            .join(LEGACY_COVERS_DIR)
            .join(format!("{id}.{}", kind.extension()))
    }
}

pub fn read_json<T: DeserializeOwned>(path: &Path) -> AppResult<Option<T>> {
    match read_if_exists(path)? {
        Some(bytes) => serde_json::from_slice(&bytes).map(Some).map_err(|error| {
            AppError::new(
                AppErrorCode::Io,
                format!("file {} is not valid: {error}", path.display()),
            )
        }),
        None => Ok(None),
    }
}

pub fn write_json<T: Serialize>(path: &Path, value: &T) -> AppResult<()> {
    let bytes = serde_json::to_vec_pretty(value).map_err(|error| {
        AppError::new(
            AppErrorCode::Io,
            format!("cannot encode {}: {error}", path.display()),
        )
    })?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    write_atomic(path, &bytes)?;
    Ok(())
}

fn read_entries(dir: &Path) -> std::io::Result<Vec<std::io::Result<fs::DirEntry>>> {
    match fs::read_dir(dir) {
        Ok(entries) => Ok(entries.collect()),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(Vec::new()),
        Err(error) => Err(error),
    }
}

fn is_image(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| IMAGE_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str()))
}

fn is_cover(root: &Path, path: &Path) -> bool {
    path.parent() == Some(root)
        && CoverKind::ALL.into_iter().any(|kind| {
            path.file_name().and_then(|name| name.to_str()) == Some(cover_name(kind).as_str())
        })
}

fn is_copy_skipped(relative: &Path) -> bool {
    let normalized = relative.to_string_lossy().replace('\\', "/");
    COPY_SKIPPED_PATHS.contains(&normalized.as_str())
        || relative
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| COPY_SKIPPED_EXTENSIONS.contains(&ext))
}
