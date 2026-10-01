use crate::features::browser::service::BrowserSessionService;
use crate::features::pipeline::codex_image::CodexImageGenerator;
use crate::features::pipeline::jobs::image::WideImage;
use crate::features::pipeline::jobs::image::WideImageEngines;
use crate::features::pipeline::jobs::image::outcome_failure;
use crate::features::pipeline::log::RunLog;
use crate::features::preproduction::lookbook::files::LookbookFiles;
use crate::features::preproduction::lookbook::files::require_project_file;
use crate::features::preproduction::lookbook::models::LookbookGenerateRequest;
use crate::features::preproduction::lookbook::models::LookbookImage;
use crate::features::preproduction::lookbook::models::LookbookSource;
use crate::features::preproduction::scripting::files::require_safe_id;
use crate::features::production::canvas::files::CanvasFiles;
use crate::features::project::service::ProjectService;
use crate::features::workspace::session::WorkspaceSession;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use chrono::Utc;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;

const IMAGE_EXTENSION: &str = "png";
const TASK_LABEL: &str = "lookbook image";

#[derive(Clone)]
pub struct LookbookGenerator {
    projects: ProjectService,
    engines: WideImageEngines,
}

impl LookbookGenerator {
    pub fn new(
        projects: ProjectService,
        browser: Arc<BrowserSessionService>,
        codex: CodexImageGenerator,
    ) -> Self {
        Self {
            projects,
            engines: WideImageEngines::new(browser, codex),
        }
    }

    pub fn render(
        &self,
        session: &WorkspaceSession,
        request: LookbookGenerateRequest,
    ) -> AppResult<LookbookImage> {
        require_safe_id("entry", &request.entry_id)?;
        require_safe_id("variant", &request.variant_id)?;
        if request.prompt.trim().is_empty() {
            return Err(AppError::invalid("lookbook prompt must not be empty"));
        }
        let project_dir = self
            .projects
            .open(session)?
            .project_dir(request.project_id)?;
        let images = match request.reference_path.as_deref() {
            Some(path) => vec![require_project_file(&project_dir, path)?],
            None => Vec::new(),
        };
        let out = LookbookFiles::new(&project_dir).image_path(
            &request.entry_id,
            &request.variant_id,
            Utc::now().timestamp_millis(),
            IMAGE_EXTENSION,
        )?;
        let image = WideImage {
            engine: request.engine,
            prompt: request.prompt,
            images,
            out: out.clone(),
        };
        let log = RunLog::none().task(0, TASK_LABEL);
        self.engines
            .render(
                &CanvasFiles::new(&project_dir),
                request.project_id,
                image,
                &log,
                &|_| {},
                &AtomicBool::new(false),
            )
            .map_err(outcome_failure)?;
        Ok(LookbookImage::new(&out, LookbookSource::Generated))
    }
}
