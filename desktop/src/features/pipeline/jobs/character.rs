use crate::features::browser::service::BrowserSessionService;
use crate::features::canvas::files::CanvasFiles;
use crate::features::character::files::CharacterFiles;
use crate::features::character::models::CharacterEngine;
use crate::features::character::models::CharacterRunParams;
use crate::features::character::models::CharacterSheetTask;
use crate::features::character::models::SheetFile;
use crate::features::pipeline::codex_image::CodexImageGenerator;
use crate::features::pipeline::codex_image::CodexImageRequest;
use crate::features::pipeline::job::JobFactory;
use crate::features::pipeline::job::PipelineJob;
use crate::features::pipeline::job::TaskOutcome;
use crate::features::pipeline::jobs::audio::pipeline_error;
use crate::features::pipeline::jobs::image::DEFAULT_FLOW_MODEL;
use crate::features::pipeline::jobs::image::FlowSettings;
use crate::features::pipeline::jobs::image::flow_request;
use crate::features::pipeline::jobs::image::generate_codex;
use crate::features::pipeline::jobs::image::generate_flow;
use crate::features::pipeline::jobs::image::lock;
use crate::features::pipeline::jobs::image::project_failure;
use crate::features::pipeline::log::TaskLog;
use crate::features::pipeline::models::JobOwner;
use crate::features::pipeline::models::PipelineError;
use crate::features::pipeline::models::PipelineResult;
use crate::features::pipeline::models::PipelineTask;
use crate::features::pipeline::models::TaskRequest;
use crate::features::project::service::ProjectService;
use crate::features::scripting::files::require_safe_id;
use crate::features::workspace::session::WorkspaceSession;
use chrono::Utc;
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::Ordering;

pub const KIND_CHARACTER: &str = "character";
const SCOPE: &str = "character";
const FLOW_ASPECT: &str = "16:9";
const CODEX_ASPECT: &str = "3:2";
const SHEET_EXTENSION: &str = "png";

struct SheetRender<'a> {
    sheet: &'a CharacterSheetTask,
    images: Vec<PathBuf>,
    out: PathBuf,
}

pub struct CharacterJob {
    workspace_dir: PathBuf,
    project_dir: PathBuf,
    project_id: i64,
    files: CharacterFiles,
    flow_files: CanvasFiles,
    browser: Arc<BrowserSessionService>,
    codex: CodexImageGenerator,
    sheets: HashMap<String, CharacterSheetTask>,
    flow_gate: Mutex<()>,
}

impl CharacterJob {
    fn sheet(&self, key: &str) -> Result<&CharacterSheetTask, String> {
        self.sheets
            .get(key)
            .ok_or_else(|| format!("sheet {key} is not part of this run"))
    }

    fn reference_of(&self, sheet: &CharacterSheetTask) -> Result<Option<PathBuf>, String> {
        let Some(path) = sheet.reference_path.as_deref() else {
            return Ok(None);
        };
        let root = fs::canonicalize(&self.project_dir).map_err(|error| error.to_string())?;
        match fs::canonicalize(path) {
            Ok(file) if file.starts_with(&root) && file.is_file() => Ok(Some(file)),
            _ => Err(format!("reference image {path} is missing")),
        }
    }

    fn render(
        &self,
        render: SheetRender,
        log: &TaskLog,
        progress: &dyn Fn(u8),
        cancel: &AtomicBool,
    ) -> Result<(), TaskOutcome> {
        match render.sheet.engine {
            CharacterEngine::Flow => self.render_flow(render, log, progress, cancel),
            CharacterEngine::Codex => self.render_codex(render, log, progress, cancel),
        }
    }

    fn render_flow(
        &self,
        render: SheetRender,
        log: &TaskLog,
        progress: &dyn Fn(u8),
        cancel: &AtomicBool,
    ) -> Result<(), TaskOutcome> {
        let settings = FlowSettings {
            model: DEFAULT_FLOW_MODEL,
            aspect: FLOW_ASPECT,
            prompt: render.sheet.prompt.clone(),
            images: render.images,
        };
        let _gate = lock(&self.flow_gate);
        if cancel.load(Ordering::SeqCst) {
            return Err(TaskOutcome::Cancelled);
        }
        let request = flow_request(&self.flow_files, self.project_id, settings, render.out)?;
        generate_flow(
            &self.browser,
            &self.flow_files,
            &request,
            log,
            progress,
            cancel,
        )?;
        Ok(())
    }

    fn render_codex(
        &self,
        render: SheetRender,
        log: &TaskLog,
        progress: &dyn Fn(u8),
        cancel: &AtomicBool,
    ) -> Result<(), TaskOutcome> {
        let request = CodexImageRequest {
            prompt: render.sheet.prompt.clone(),
            aspect: CODEX_ASPECT.to_string(),
            images: render.images,
            out: render.out,
        };
        generate_codex(&self.codex, &request, log, progress, cancel)?;
        Ok(())
    }

    fn publish(
        &self,
        sheet: &CharacterSheetTask,
        out: &Path,
        log: &TaskLog,
        progress: &dyn Fn(u8),
    ) -> Result<(), TaskOutcome> {
        let file = SheetFile::generated(
            out,
            sheet.engine,
            sheet.prompt.clone(),
            sheet.reference_path.is_some(),
        );
        self.files
            .write_latest(&sheet.character_id, &sheet.outfit_id, &file)
            .map_err(project_failure)?;
        log.line(&format!("saved {}", file.path));
        progress(100);
        Ok(())
    }
}

impl PipelineJob for CharacterJob {
    fn kind(&self) -> &'static str {
        KIND_CHARACTER
    }

    fn owner(&self) -> JobOwner {
        JobOwner::Project(self.project_id)
    }

    fn scope(&self) -> String {
        SCOPE.to_string()
    }

    fn dir(&self) -> &Path {
        &self.workspace_dir
    }

    fn validate(&self, tasks: &[TaskRequest]) -> PipelineResult<()> {
        for task in tasks {
            require_safe_id("sheet", &task.chapter_id).map_err(pipeline_error)?;
            let sheet = self
                .sheet(&task.chapter_id)
                .map_err(PipelineError::invalid)?;
            require_safe_id("character", &sheet.character_id).map_err(pipeline_error)?;
            require_safe_id("outfit", &sheet.outfit_id).map_err(pipeline_error)?;
            if sheet.prompt.trim().is_empty() {
                return Err(PipelineError::invalid("sheet prompt must not be empty"));
            }
            self.reference_of(sheet).map_err(PipelineError::invalid)?;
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
        if cancel.load(Ordering::SeqCst) {
            return Err(TaskOutcome::Cancelled);
        }
        let sheet = self.sheet(&task.chapter_id).map_err(TaskOutcome::Failed)?;
        let reference = self.reference_of(sheet).map_err(TaskOutcome::Failed)?;
        let out = self
            .files
            .sheet_path(
                &sheet.character_id,
                &sheet.outfit_id,
                Utc::now().timestamp_millis(),
                SHEET_EXTENSION,
            )
            .map_err(project_failure)?;
        log.line(&format!(
            "running sheet {} of character {}",
            sheet.outfit_id, sheet.character_id
        ));
        let render = SheetRender {
            sheet,
            images: reference.into_iter().collect(),
            out: out.clone(),
        };
        self.render(render, log, progress, cancel)?;
        self.publish(sheet, &out, log, progress)
    }
}

pub struct CharacterJobFactory {
    projects: ProjectService,
    browser: Arc<BrowserSessionService>,
    codex: CodexImageGenerator,
}

impl CharacterJobFactory {
    pub fn new(
        projects: ProjectService,
        browser: Arc<BrowserSessionService>,
        codex: CodexImageGenerator,
    ) -> Self {
        Self {
            projects,
            browser,
            codex,
        }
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
        let projects = self.projects.open(session).map_err(pipeline_error)?;
        let project_dir = projects.project_dir(project_id).map_err(pipeline_error)?;
        Ok(Box::new(CharacterJob {
            workspace_dir: projects.dir().to_path_buf(),
            files: CharacterFiles::new(&project_dir),
            flow_files: CanvasFiles::new(&project_dir),
            project_dir,
            project_id,
            browser: self.browser.clone(),
            codex: self.codex.clone(),
            sheets: sheets_of(params)?,
            flow_gate: Mutex::new(()),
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
