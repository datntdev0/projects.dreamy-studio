use crate::features::preproduction::scripting::files::require_unit_id;
use crate::features::production::storybook::models::BeatSheet;
use crate::features::project::files::read_json;
use crate::features::project::files::write_json;
use crate::models::error::AppResult;
use std::fs;
use std::path::Path;
use std::path::PathBuf;

const STORYBOOK_DIR: &str = "storybook";
const UNITS_DIR: &str = "units";

#[derive(Debug, Clone)]
pub struct StorybookFiles {
    dir: PathBuf,
}

impl StorybookFiles {
    pub fn new(project_dir: &Path) -> Self {
        Self {
            dir: project_dir.join(STORYBOOK_DIR),
        }
    }

    pub fn read_sheet(&self, chapter_id: &str) -> AppResult<Option<BeatSheet>> {
        read_json(&self.unit_path(chapter_id)?)
    }

    pub fn write_sheet(&self, sheet: &BeatSheet) -> AppResult<()> {
        let path = self.unit_path(&sheet.chapter_id)?;
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        write_json(&path, sheet)
    }

    fn unit_path(&self, chapter_id: &str) -> AppResult<PathBuf> {
        require_unit_id(chapter_id)?;
        Ok(self.dir.join(UNITS_DIR).join(format!("{chapter_id}.json")))
    }
}
