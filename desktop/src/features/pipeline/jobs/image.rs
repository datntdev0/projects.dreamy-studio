use crate::features::browser::image::FlowImageRequest;
use crate::features::browser::image::FlowImageResult;
use crate::features::browser::models::BrowserError;
use crate::features::browser::models::BrowserErrorCode;
use crate::features::browser::service::BrowserSessionService;
use crate::features::production::canvas::files::CanvasFiles;
use crate::features::library::models::LibraryError;
use crate::features::pipeline::codex_image::CodexImageGenerator;
use crate::features::pipeline::codex_image::CodexImageRequest;
use crate::features::pipeline::codex_image::CodexImageResult;
use crate::features::pipeline::job::TaskOutcome;
use crate::features::pipeline::log::TaskLog;
use crate::models::error::AppError;
use crate::models::error::AppErrorCode;
use serde::Deserialize;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::MutexGuard;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::Ordering;

pub const DEFAULT_FLOW_MODEL: &str = "nb-2.1";
const FLOW_PROJECT_PREFIX: &str = "DreamyStudio - ";
const WIDE_FLOW_ASPECT: &str = "16:9";
const WIDE_CODEX_ASPECT: &str = "3:2";

pub struct FlowSettings<'a> {
    pub model: &'a str,
    pub aspect: &'a str,
    pub prompt: String,
    pub images: Vec<PathBuf>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ImageEngine {
    #[default]
    Flow,
    Codex,
}

pub struct WideImage {
    pub engine: ImageEngine,
    pub prompt: String,
    pub images: Vec<PathBuf>,
    pub out: PathBuf,
}

#[derive(Clone)]
pub struct WideImageEngines {
    browser: Arc<BrowserSessionService>,
    codex: CodexImageGenerator,
    flow_gate: Arc<Mutex<()>>,
}

impl WideImageEngines {
    pub fn new(browser: Arc<BrowserSessionService>, codex: CodexImageGenerator) -> Self {
        Self {
            browser,
            codex,
            flow_gate: Arc::new(Mutex::new(())),
        }
    }

    pub fn render(
        &self,
        flow_files: &CanvasFiles,
        project_id: i64,
        image: WideImage,
        log: &TaskLog,
        progress: &dyn Fn(u8),
        cancel: &AtomicBool,
    ) -> Result<(), TaskOutcome> {
        match image.engine {
            ImageEngine::Flow => {
                self.render_flow(flow_files, project_id, image, log, progress, cancel)
            }
            ImageEngine::Codex => self.render_codex(image, log, progress, cancel),
        }
    }

    fn render_flow(
        &self,
        flow_files: &CanvasFiles,
        project_id: i64,
        image: WideImage,
        log: &TaskLog,
        progress: &dyn Fn(u8),
        cancel: &AtomicBool,
    ) -> Result<(), TaskOutcome> {
        let settings = FlowSettings {
            model: DEFAULT_FLOW_MODEL,
            aspect: WIDE_FLOW_ASPECT,
            prompt: image.prompt,
            images: image.images,
        };
        let _gate = lock(&self.flow_gate);
        if cancel.load(Ordering::SeqCst) {
            return Err(TaskOutcome::Cancelled);
        }
        let request = flow_request(flow_files, project_id, settings, image.out)?;
        generate_flow(&self.browser, flow_files, &request, log, progress, cancel)?;
        Ok(())
    }

    fn render_codex(
        &self,
        image: WideImage,
        log: &TaskLog,
        progress: &dyn Fn(u8),
        cancel: &AtomicBool,
    ) -> Result<(), TaskOutcome> {
        let request = CodexImageRequest {
            prompt: image.prompt,
            aspect: WIDE_CODEX_ASPECT.to_string(),
            images: image.images,
            out: image.out,
        };
        generate_codex(&self.codex, &request, log, progress, cancel)?;
        Ok(())
    }
}

pub fn flow_request(
    files: &CanvasFiles,
    project_id: i64,
    settings: FlowSettings,
    out: PathBuf,
) -> Result<FlowImageRequest, TaskOutcome> {
    Ok(FlowImageRequest {
        project_name: format!("{FLOW_PROJECT_PREFIX}{project_id}"),
        flow_project_id: files.read_flow_project().map_err(project_failure)?,
        model: settings.model.to_string(),
        aspect: settings.aspect.to_string(),
        prompt: settings.prompt,
        images: settings.images,
        out,
    })
}

pub fn generate_flow(
    browser: &BrowserSessionService,
    files: &CanvasFiles,
    request: &FlowImageRequest,
    log: &TaskLog,
    progress: &dyn Fn(u8),
    cancel: &AtomicBool,
) -> Result<FlowImageResult, TaskOutcome> {
    log.line(&format!(
        "generating image on Google Flow with {} at {} and {} reference images",
        request.model,
        request.aspect,
        request.images.len()
    ));
    let result = browser
        .generate_image(request, progress, cancel)
        .map_err(browser_failure)?;
    log.line(&format!(
        "reused {} of {} reference images from the Google Flow library",
        result.reused_images,
        request.images.len()
    ));
    remember_flow_project(files, request, &result)?;
    Ok(result)
}

pub fn generate_codex(
    codex: &CodexImageGenerator,
    request: &CodexImageRequest,
    log: &TaskLog,
    progress: &dyn Fn(u8),
    cancel: &AtomicBool,
) -> Result<CodexImageResult, TaskOutcome> {
    log.line(&format!(
        "generating image on ChatGPT through Codex CLI at {} and {} reference images",
        request.aspect,
        request.images.len()
    ));
    let result = codex.generate(request, progress, cancel)?;
    log.line(&format!(
        "Codex thread {} replied: {}",
        result.thread_id, result.message
    ));
    Ok(result)
}

fn remember_flow_project(
    files: &CanvasFiles,
    request: &FlowImageRequest,
    result: &FlowImageResult,
) -> Result<(), TaskOutcome> {
    if request.flow_project_id.as_deref() == Some(result.flow_project_id.as_str()) {
        return Ok(());
    }
    files
        .write_flow_project(&result.flow_project_id)
        .map_err(project_failure)
}

pub fn failure(message: &str) -> TaskOutcome {
    TaskOutcome::Failed(message.to_string())
}

pub fn browser_failure(error: BrowserError) -> TaskOutcome {
    match error.code {
        BrowserErrorCode::Cancelled => TaskOutcome::Cancelled,
        _ => TaskOutcome::Failed(error.message),
    }
}

pub fn project_failure(error: AppError) -> TaskOutcome {
    TaskOutcome::Failed(error.detail)
}

pub fn outcome_failure(outcome: TaskOutcome) -> AppError {
    match outcome {
        TaskOutcome::Failed(detail) => AppError::new(AppErrorCode::BackendFailed, detail),
        TaskOutcome::Cancelled => AppError::new(AppErrorCode::BackendFailed, "cancelled"),
    }
}

pub fn library_failure(error: LibraryError) -> TaskOutcome {
    TaskOutcome::Failed(error.detail)
}

pub fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    match mutex.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    }
}
