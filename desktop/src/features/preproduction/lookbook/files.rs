use crate::features::preproduction::lookbook::models::LookbookFile;
use crate::features::project::files::read_json;
use crate::features::project::files::write_json;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use std::fs;
use std::path::Path;
use std::path::PathBuf;

const LOOKBOOK_DIR: &str = "lookbook";
const BOOK_FILE: &str = "lookbook.json";
const IMAGES_DIR: &str = "images";

#[derive(Debug, Clone)]
pub struct LookbookFiles {
    dir: PathBuf,
}

impl LookbookFiles {
    pub fn new(project_dir: &Path) -> Self {
        Self {
            dir: project_dir.join(LOOKBOOK_DIR),
        }
    }

    pub fn read_book(&self) -> AppResult<Option<LookbookFile>> {
        read_json(&self.dir.join(BOOK_FILE))
    }

    pub fn write_book(&self, book: &LookbookFile) -> AppResult<()> {
        write_json(&self.dir.join(BOOK_FILE), book)
    }

    pub fn image_path(
        &self,
        entry_id: &str,
        variant_id: &str,
        generated_at: i64,
        extension: &str,
    ) -> AppResult<PathBuf> {
        let dir = self.dir.join(IMAGES_DIR).join(entry_id).join(variant_id);
        fs::create_dir_all(&dir)?;
        Ok(dir.join(format!("{generated_at}.{extension}")))
    }
}

pub fn require_project_file(project_dir: &Path, path: &str) -> AppResult<PathBuf> {
    let root = fs::canonicalize(project_dir).map_err(|_| missing_reference(path))?;
    match fs::canonicalize(path) {
        Ok(file) if file.starts_with(&root) && file.is_file() => Ok(file),
        _ => Err(missing_reference(path)),
    }
}

fn missing_reference(path: &str) -> AppError {
    AppError::invalid(format!("reference image {path} is missing"))
}
