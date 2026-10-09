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
use std::sync::Mutex;
use std::sync::MutexGuard;
use std::sync::atomic::AtomicBool;

const WIDE_CODEX_ASPECT: &str = "3:2";

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ImageEngine {
    #[default]
    #[serde(other)]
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
    codex: CodexImageGenerator,
}

impl WideImageEngines {
    pub fn new(codex: CodexImageGenerator) -> Self {
        Self { codex }
    }

    pub fn render(
        &self,
        image: WideImage,
        log: &TaskLog,
        progress: &dyn Fn(u8),
        cancel: &AtomicBool,
    ) -> Result<(), TaskOutcome> {
        match image.engine {
            ImageEngine::Codex => self.render_codex(image, log, progress, cancel),
        }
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

pub fn failure(message: &str) -> TaskOutcome {
    TaskOutcome::Failed(message.to_string())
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
