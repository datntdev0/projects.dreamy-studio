use crate::features::character::models::CharacterRunParams;
use crate::features::character::models::CharacterSheetTask;
use crate::features::pipeline::job::JobFactory;
use crate::features::pipeline::job::PipelineJob;
use crate::features::pipeline::job::TaskOutcome;
use crate::features::pipeline::jobs::audio::pipeline_error;
use crate::features::pipeline::jobs::character_sheet::CharacterSheetGenerator;
use crate::features::pipeline::jobs::character_sheet::SheetRenderer;
use crate::features::pipeline::log::TaskLog;
use crate::features::pipeline::models::JobOwner;
use crate::features::pipeline::models::PipelineError;
use crate::features::pipeline::models::PipelineResult;
use crate::features::pipeline::models::PipelineTask;
use crate::features::pipeline::models::TaskRequest;
use crate::features::preproduction::scripting::files::require_safe_id;
use crate::features::workspace::session::WorkspaceSession;
use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::AtomicBool;

pub const KIND_CHARACTER: &str = "character";
const SCOPE: &str = "character";

pub struct CharacterJob {
    renderer: SheetRenderer,
    sheets: HashMap<String, CharacterSheetTask>,
}

impl CharacterJob {
    fn sheet(&self, key: &str) -> Result<&CharacterSheetTask, String> {
        self.sheets
            .get(key)
            .ok_or_else(|| format!("sheet {key} is not part of this run"))
    }
}

impl PipelineJob for CharacterJob {
    fn kind(&self) -> &'static str {
        KIND_CHARACTER
    }

    fn owner(&self) -> JobOwner {
        JobOwner::Project(self.renderer.project_id())
    }

    fn scope(&self) -> String {
        SCOPE.to_string()
    }

    fn dir(&self) -> &Path {
        self.renderer.workspace_dir()
    }

    fn validate(&self, tasks: &[TaskRequest]) -> PipelineResult<()> {
        for task in tasks {
            require_safe_id("sheet", &task.chapter_id).map_err(pipeline_error)?;
            let sheet = self
                .sheet(&task.chapter_id)
                .map_err(PipelineError::invalid)?;
            self.renderer.validate(sheet).map_err(pipeline_error)?;
        }
        Ok(())
    }

    fn prepare(&self) -> Result<(), String> {
        Ok(())
    }

    fn run(
        &self,
        task: &PipelineTask,
        log: &TaskLog,
        progress: &dyn Fn(u8),
        cancel: &AtomicBool,
    ) -> Result<(), TaskOutcome> {
        let sheet = self.sheet(&task.chapter_id).map_err(TaskOutcome::Failed)?;
        self.renderer.run(sheet, log, progress, cancel)?;
        Ok(())
    }
}

pub struct CharacterJobFactory {
    generator: CharacterSheetGenerator,
}

impl CharacterJobFactory {
    pub fn new(generator: CharacterSheetGenerator) -> Self {
        Self { generator }
    }
}

impl JobFactory for CharacterJobFactory {
    fn kind(&self) -> &'static str {
        KIND_CHARACTER
    }

    fn create(
        &self,
        session: &WorkspaceSession,
        owner: JobOwner,
        params: &serde_json::Value,
    ) -> PipelineResult<Box<dyn PipelineJob>> {
        let project_id = owner.require_project()?;
        let renderer = self
            .generator
            .open(session, project_id)
            .map_err(pipeline_error)?;
        Ok(Box::new(CharacterJob {
            renderer,
            sheets: sheets_of(params)?,
        }))
    }
}

fn sheets_of(params: &serde_json::Value) -> PipelineResult<HashMap<String, CharacterSheetTask>> {
    let run: CharacterRunParams = serde_json::from_value(params.clone())
        .map_err(|error| PipelineError::invalid(format!("character run is malformed: {error}")))?;
    Ok(run
        .sheets
        .into_iter()
        .map(|sheet| (sheet.key.clone(), sheet))
        .collect())
}
