use crate::features::project::limits::require_unique_ids;
use crate::features::project::service::ProjectWorkspace;
use crate::features::settings::prompts::files::PromptFiles;
use crate::features::settings::prompts::models::PROMPTS_FORMAT;
use crate::features::settings::prompts::models::PROMPTS_VERSION;
use crate::features::settings::prompts::models::PromptTemplatesFile;
use crate::models::error::AppResult;

#[derive(Debug, Clone)]
pub struct PromptWorkspace {
    projects: ProjectWorkspace,
}

impl PromptWorkspace {
    pub fn new(projects: ProjectWorkspace) -> Self {
        Self { projects }
    }

    pub fn get(&self) -> AppResult<PromptTemplatesFile> {
        PromptFiles::new(self.projects.dir()).read_templates()
    }

    pub fn save(&self, file: PromptTemplatesFile) -> AppResult<()> {
        require_unique_ids(
            "prompt template",
            file.templates.iter().map(|item| &item.id),
        )?;
        require_unique_ids("prompt style", file.styles.iter().map(|item| &item.id))?;
        let stored = PromptTemplatesFile {
            format: PROMPTS_FORMAT.to_string(),
            version: PROMPTS_VERSION,
            ..file
        };
        PromptFiles::new(self.projects.dir()).write_templates(&stored)
    }
}
