use crate::features::preproduction::scripting::files::require_safe_id;
use crate::features::preproduction::scripting::files::require_unit_id;
use crate::features::production::storybook::models::BeatSheet;
use crate::features::project::files::read_json;
use crate::features::project::files::write_json;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use crate::shared::files::remove_dir_if_exists;
use std::fs;
use std::path::Path;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::MutexGuard;

const STORYBOOK_DIR: &str = "storybook";
const UNITS_DIR: &str = "units";
const IMAGES_DIR: &str = "images";

static SHEET_LOCK: Mutex<()> = Mutex::new(());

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

    pub fn delete(&self) -> AppResult<()> {
        let _guard = sheet_lock();
        remove_dir_if_exists(&self.dir)?;
        Ok(())
    }

    pub fn read_sheet(&self, chapter_id: &str) -> AppResult<Option<BeatSheet>> {
        read_json(&self.unit_path(chapter_id)?)
    }

    pub fn update_sheet(
        &self,
        chapter_id: &str,
        change: impl FnOnce(&mut BeatSheet) -> AppResult<()>,
    ) -> AppResult<BeatSheet> {
        let _guard = sheet_lock();
        let mut sheet = self.read_sheet(chapter_id)?.unwrap_or_else(|| BeatSheet {
            chapter_id: chapter_id.to_string(),
            ..BeatSheet::default()
        });
        change(&mut sheet)?;
        self.write_sheet(&sheet)?;
        Ok(sheet)
    }

    pub fn set_image(
        &self,
        chapter_id: &str,
        beat_no: u32,
        image: Option<String>,
    ) -> AppResult<BeatSheet> {
        self.update_sheet(chapter_id, |sheet| {
            let beat = sheet
                .beats
                .iter_mut()
                .find(|beat| beat.no == beat_no)
                .ok_or_else(|| AppError::invalid(format!("beat {beat_no} does not exist")))?;
            beat.image = image;
            Ok(())
        })
    }

    pub fn image_path(&self, scene_id: &str, stamp: i64, extension: &str) -> AppResult<PathBuf> {
        require_safe_id("scene", scene_id)?;
        let dir = self.dir.join(IMAGES_DIR).join(scene_id);
        fs::create_dir_all(&dir)?;
        Ok(dir.join(format!("{stamp}.{extension}")))
    }

    fn write_sheet(&self, sheet: &BeatSheet) -> AppResult<()> {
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

fn sheet_lock() -> MutexGuard<'static, ()> {
    SHEET_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}
