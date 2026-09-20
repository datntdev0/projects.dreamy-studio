use crate::features::character::files::CharacterFiles;
use crate::features::character::models::CharacterBook;
use crate::features::character::models::SheetFile;
use crate::features::character::models::SheetSource;
use crate::features::character::rules::require_valid_book;
use crate::features::library::images::IMAGE_MAX_BYTES;
use crate::features::library::images::ImageFormat;
use crate::features::library::images::probe;
use crate::features::project::models::ProjectError;
use crate::features::project::models::ProjectResult;
use crate::features::project::service::ProjectWorkspace;
use crate::features::scripting::files::require_safe_id;
use chrono::Utc;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone)]
pub struct CharacterWorkspace {
    projects: ProjectWorkspace,
}

impl CharacterWorkspace {
    pub fn new(projects: ProjectWorkspace) -> Self {
        Self { projects }
    }

    pub fn get(&self, project_id: i64) -> ProjectResult<Option<CharacterBook>> {
        self.projects
            .with_project(project_id, |_, dir| CharacterFiles::new(dir).read_book())
    }

    pub fn save(&self, project_id: i64, book: CharacterBook) -> ProjectResult<()> {
        require_valid_book(&book)?;
        self.projects.with_project(project_id, |_, dir| {
            let files = CharacterFiles::new(dir);
            files.prune_sheets(&book)?;
            files.write_book(&book)
        })
    }

    pub fn sheet_import(
        &self,
        project_id: i64,
        character_id: &str,
        outfit_id: &str,
        source: &Path,
        origin: SheetSource,
    ) -> ProjectResult<SheetFile> {
        require_safe_id("character", character_id)?;
        require_safe_id("outfit", outfit_id)?;
        let format = image_format_of(source)?;
        let bytes = read_image(source, format)?;
        self.projects.with_project(project_id, |_, dir| {
            let target = CharacterFiles::new(dir).sheet_path(
                character_id,
                outfit_id,
                Utc::now().timestamp_millis(),
                format.extension(),
            )?;
            fs::write(&target, bytes)?;
            Ok(SheetFile::imported(&target, origin))
        })
    }

    pub fn sheet_result(
        &self,
        project_id: i64,
        character_id: &str,
        outfit_id: &str,
    ) -> ProjectResult<Option<SheetFile>> {
        require_safe_id("character", character_id)?;
        require_safe_id("outfit", outfit_id)?;
        self.projects.with_project(project_id, |_, dir| {
            CharacterFiles::new(dir).read_latest(character_id, outfit_id)
        })
    }
}

fn image_format_of(source: &Path) -> ProjectResult<ImageFormat> {
    source
        .extension()
        .and_then(|extension| extension.to_str())
        .and_then(ImageFormat::from_extension)
        .ok_or_else(|| ProjectError::invalid("sheet image must be a png, jpg, webp or gif file"))
}

fn read_image(source: &Path, format: ImageFormat) -> ProjectResult<Vec<u8>> {
    if fs::metadata(source)?.len() > IMAGE_MAX_BYTES as u64 {
        return Err(ProjectError::invalid("sheet image is too large"));
    }
    let bytes = fs::read(source)?;
    probe(&bytes, format).map_err(|error| ProjectError::invalid(error.detail))?;
    Ok(bytes)
}
