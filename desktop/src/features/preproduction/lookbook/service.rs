use crate::features::library::images::IMAGE_MAX_BYTES;
use crate::features::library::images::probe;
use crate::features::pipeline::jobs::image::ImageEngine;
use crate::features::preproduction::lookbook::files::LookbookFiles;
use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::models::LookbookImage;
use crate::features::preproduction::lookbook::models::LookbookSource;
use crate::features::preproduction::lookbook::rules::require_valid_book;
use crate::features::preproduction::scripting::files::require_safe_id;
use crate::features::project::service::ProjectWorkspace;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use crate::models::media::image::ImageFormat;
use chrono::Utc;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone)]
pub struct LookbookWorkspace {
    projects: ProjectWorkspace,
}

impl LookbookWorkspace {
    pub fn new(projects: ProjectWorkspace) -> Self {
        Self { projects }
    }

    pub fn get(&self, project_id: i64) -> AppResult<Option<LookbookBook>> {
        self.projects.with_project(project_id, |_, dir| {
            Ok(LookbookFiles::new(dir).read_book()?.map(|file| file.book))
        })
    }

    pub fn save(&self, project_id: i64, book: LookbookBook) -> AppResult<()> {
        require_valid_book(&book)?;
        self.projects.with_project(project_id, |_, dir| {
            LookbookFiles::new(dir).write_book(&book.into())
        })
    }

    pub fn update<T>(
        &self,
        project_id: i64,
        change: impl FnOnce(&mut LookbookBook) -> AppResult<T>,
    ) -> AppResult<T> {
        self.projects.with_project(project_id, |_, dir| {
            let files = LookbookFiles::new(dir);
            let mut book = files.read_book()?.map_or_else(blank_book, |file| file.book);
            let result = change(&mut book)?;
            require_valid_book(&book)?;
            files.write_book(&book.into())?;
            Ok(result)
        })
    }

    pub fn import(
        &self,
        project_id: i64,
        entry_id: &str,
        variant_id: &str,
        source: &Path,
        origin: LookbookSource,
    ) -> AppResult<LookbookImage> {
        require_safe_id("entry", entry_id)?;
        require_safe_id("variant", variant_id)?;
        let format = image_format_of(source)?;
        let bytes = read_image(source, format)?;
        self.projects.with_project(project_id, |_, dir| {
            let target = LookbookFiles::new(dir).image_path(
                entry_id,
                variant_id,
                Utc::now().timestamp_millis(),
                &source_extension(source, format),
            )?;
            fs::write(&target, bytes)?;
            Ok(LookbookImage::new(&target, origin))
        })
    }
}

fn blank_book() -> LookbookBook {
    LookbookBook {
        engine: ImageEngine::Codex,
        ..LookbookBook::default()
    }
}

fn source_extension(source: &Path, format: ImageFormat) -> String {
    source
        .extension()
        .and_then(|extension| extension.to_str())
        .map_or_else(|| format.extension().to_string(), str::to_ascii_lowercase)
}

fn image_format_of(source: &Path) -> AppResult<ImageFormat> {
    source
        .extension()
        .and_then(|extension| extension.to_str())
        .and_then(ImageFormat::from_extension)
        .ok_or_else(|| AppError::invalid("lookbook image must be a png, jpg, webp or gif file"))
}

fn read_image(source: &Path, format: ImageFormat) -> AppResult<Vec<u8>> {
    if fs::metadata(source)?.len() > IMAGE_MAX_BYTES as u64 {
        return Err(AppError::invalid("lookbook image is too large"));
    }
    let bytes = fs::read(source)?;
    probe(&bytes, format).map_err(|error| AppError::invalid(error.detail))?;
    Ok(bytes)
}
