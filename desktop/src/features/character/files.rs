use crate::features::character::models::CharacterBook;
use crate::features::character::models::SheetFile;
use crate::features::project::files::read_json;
use crate::features::project::files::write_json;
use crate::features::project::models::ProjectResult;
use std::collections::HashMap;
use std::collections::HashSet;
use std::fs;
use std::io::ErrorKind;
use std::path::Path;
use std::path::PathBuf;

const CHARACTER_DIR: &str = "character";
const BOOK_FILE: &str = "book.json";
const SHEETS_DIR: &str = "sheets";
const LATEST_FILE: &str = "latest.json";

#[derive(Debug, Clone)]
pub struct CharacterFiles {
    dir: PathBuf,
}

impl CharacterFiles {
    pub fn new(project_dir: &Path) -> Self {
        Self {
            dir: project_dir.join(CHARACTER_DIR),
        }
    }

    pub fn read_book(&self) -> ProjectResult<Option<CharacterBook>> {
        read_json(&self.dir.join(BOOK_FILE))
    }

    pub fn write_book(&self, book: &CharacterBook) -> ProjectResult<()> {
        write_json(&self.dir.join(BOOK_FILE), book)
    }

    pub fn sheet_path(
        &self,
        character_id: &str,
        outfit_id: &str,
        generated_at: i64,
        extension: &str,
    ) -> ProjectResult<PathBuf> {
        let dir = self.outfit_dir(character_id, outfit_id);
        fs::create_dir_all(&dir)?;
        Ok(dir.join(format!("{generated_at}.{extension}")))
    }

    pub fn read_latest(
        &self,
        character_id: &str,
        outfit_id: &str,
    ) -> ProjectResult<Option<SheetFile>> {
        read_json(&self.latest_path(character_id, outfit_id))
    }

    pub fn write_latest(
        &self,
        character_id: &str,
        outfit_id: &str,
        file: &SheetFile,
    ) -> ProjectResult<()> {
        write_json(&self.latest_path(character_id, outfit_id), file)
    }

    pub fn prune_sheets(&self, book: &CharacterBook) -> ProjectResult<()> {
        let keep: HashMap<&str, HashSet<&str>> = book
            .characters
            .iter()
            .map(|character| {
                let outfits = character.outfits.iter().map(|outfit| outfit.id.as_str());
                (character.id.as_str(), outfits.collect())
            })
            .collect();
        for (name, path) in child_dirs(&self.dir.join(SHEETS_DIR))? {
            match keep.get(name.as_str()) {
                Some(outfits) => remove_unlisted(&path, outfits)?,
                None => fs::remove_dir_all(path)?,
            }
        }
        Ok(())
    }

    fn outfit_dir(&self, character_id: &str, outfit_id: &str) -> PathBuf {
        self.dir.join(SHEETS_DIR).join(character_id).join(outfit_id)
    }

    fn latest_path(&self, character_id: &str, outfit_id: &str) -> PathBuf {
        self.outfit_dir(character_id, outfit_id).join(LATEST_FILE)
    }
}

fn child_dirs(dir: &Path) -> ProjectResult<Vec<(String, PathBuf)>> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error.into()),
    };
    let mut dirs = Vec::new();
    for entry in entries {
        let entry = entry?;
        if let Some(name) = entry.file_name().to_str()
            && entry.file_type()?.is_dir()
        {
            dirs.push((name.to_string(), entry.path()));
        }
    }
    Ok(dirs)
}

fn remove_unlisted(dir: &Path, keep: &HashSet<&str>) -> ProjectResult<()> {
    for (name, path) in child_dirs(dir)? {
        if !keep.contains(name.as_str()) {
            fs::remove_dir_all(path)?;
        }
    }
    Ok(())
}
