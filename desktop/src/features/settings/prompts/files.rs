use crate::features::project::files::read_json;
use crate::features::project::files::write_json;
use crate::features::settings::prompts::models::PromptTemplatesFile;
use crate::models::error::AppResult;
use std::path::Path;
use std::path::PathBuf;

const PROMPTS_DIR: &str = "prompts";
const TEMPLATES_FILE: &str = "templates.json";

#[derive(Debug, Clone)]
pub struct PromptFiles {
    dir: PathBuf,
}

impl PromptFiles {
    pub fn new(workspace_dir: &Path) -> Self {
        Self {
            dir: workspace_dir.join(PROMPTS_DIR),
        }
    }

    pub fn read_templates(&self) -> AppResult<PromptTemplatesFile> {
        Ok(read_json(&self.dir.join(TEMPLATES_FILE))?.unwrap_or_default())
    }

    pub fn write_templates(&self, file: &PromptTemplatesFile) -> AppResult<()> {
        write_json(&self.dir.join(TEMPLATES_FILE), file)
    }
}
