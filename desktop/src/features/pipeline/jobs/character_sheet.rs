use crate::features::browser::service::BrowserSessionService;
use crate::features::canvas::files::CanvasFiles;
use crate::features::character::files::CharacterFiles;
use crate::features::character::models::CharacterEngine;
use crate::features::character::models::CharacterSheetTask;
use crate::features::character::models::SheetFile;
use crate::features::pipeline::codex_image::CodexImageGenerator;
use crate::features::pipeline::codex_image::CodexImageRequest;
use crate::features::pipeline::job::TaskOutcome;
use crate::features::pipeline::jobs::image::DEFAULT_FLOW_MODEL;
use crate::features::pipeline::jobs::image::FlowSettings;
use crate::features::pipeline::jobs::image::flow_request;
use crate::features::pipeline::jobs::image::generate_codex;
use crate::features::pipeline::jobs::image::generate_flow;
use crate::features::pipeline::jobs::image::lock;
use crate::features::pipeline::jobs::image::project_failure;
use crate::features::pipeline::log::TaskLog;
use crate::features::project::models::ProjectError;
use crate::features::project::models::ProjectResult;
use crate::features::project::service::ProjectService;
use crate::features::scripting::files::require_safe_id;
use crate::features::workspace::session::WorkspaceSession;
use chrono::Utc;
use std::fs;
use std::path::Path;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::Ordering;

const FLOW_ASPECT: &str = "16:9";
const CODEX_ASPECT: &str = "3:2";
const SHEET_EXTENSION: &str = "png";

struct SheetRender<'a> {
    sheet: &'a CharacterSheetTask,
    images: Vec<PathBuf>,
    out: PathBuf,
}

#[derive(Clone)]
pub struct CharacterSheetGenerator {
    projects: ProjectService,
    browser: Arc<BrowserSessionService>,
    codex: CodexImageGenerator,
    flow_gate: Arc<Mutex<()>>,
}

impl CharacterSheetGenerator {
    pub fn new(
        projects: ProjectService,
        browser: Arc<BrowserSessionService>,
        codex: CodexImageGenerator,
    ) -> Self {
        Self {
            projects,
            browser,
            codex,
            flow_gate: Arc::new(Mutex::new(())),
        }
    }

    pub fn open(
        &self,
        session: &WorkspaceSession,
        project_id: i64,
    ) -> ProjectResult<SheetRenderer> {
        let projects = self.projects.open(session)?;
        let project_dir = projects.project_dir(project_id)?;
        Ok(SheetRenderer {
            workspace_dir: projects.dir().to_path_buf(),
            files: CharacterFiles::new(&project_dir),
            flow_files: CanvasFiles::new(&project_dir),
            project_dir,
            project_id,
            browser: self.browser.clone(),
            codex: self.codex.clone(),
            flow_gate: self.flow_gate.clone(),
        })
    }
}

pub struct SheetRenderer {
    workspace_dir: PathBuf,
    project_dir: PathBuf,
    project_id: i64,
    files: CharacterFiles,
    flow_files: CanvasFiles,
    browser: Arc<BrowserSessionService>,
    codex: CodexImageGenerator,
    flow_gate: Arc<Mutex<()>>,
}

impl SheetRenderer {
    pub fn workspace_dir(&self) -> &Path {
        &self.workspace_dir
    }

    pub fn project_id(&self) -> i64 {
        self.project_id
    }

    pub fn validate(&self, sheet: &CharacterSheetTask) -> ProjectResult<()> {
        require_safe_id("character", &sheet.character_id)?;
        require_safe_id("outfit", &sheet.outfit_id)?;
        if sheet.prompt.trim().is_empty() {
            return Err(ProjectError::invalid("sheet prompt must not be empty"));
        }
        self.reference_of(sheet).map_err(ProjectError::invalid)?;
        Ok(())
    }

    pub fn run(
        &self,
        sheet: &CharacterSheetTask,
        log: &TaskLog,
        progress: &dyn Fn(u8),
        cancel: &AtomicBool,
    ) -> Result<SheetFile, TaskOutcome> {
        if cancel.load(Ordering::SeqCst) {
            return Err(TaskOutcome::Cancelled);
        }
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
    ) -> Result<SheetFile, TaskOutcome> {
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
        Ok(file)
    }
}
