use crate::features::browser::service::BrowserSessionService;
use crate::features::pipeline::codex_image::CodexImageGenerator;
use crate::features::pipeline::jobs::image::WideImage;
use crate::features::pipeline::jobs::image::WideImageEngines;
use crate::features::pipeline::jobs::image::outcome_failure;
use crate::features::pipeline::log::RunLog;
use crate::features::preproduction::lookbook::files::require_project_file;
use crate::features::production::canvas::files::CanvasFiles;
use crate::features::production::storybook::files::StorybookFiles;
use crate::features::production::storybook::models::StorybookChapter;
use crate::features::production::storybook::models::StorybookFrameRequest;
use crate::features::production::storybook::models::StorybookFrameResult;
use crate::features::production::storybook::models::StorybookRenderRequest;
use crate::features::production::storybook::prompt::beat_prompt;
use crate::features::production::storybook::prompt::beat_references;
use crate::features::production::storybook::service::StorybookWorkspace;
use crate::features::project::service::ProjectService;
use crate::features::settings::prompts::styles::project_art_style;
use crate::features::workspace::session::WorkspaceSession;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use chrono::Utc;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::AtomicI64;
use std::sync::atomic::Ordering;

const TASK_LABEL: &str = "storybook beat image";
const IMAGE_EXTENSION: &str = "png";

static LAST_STAMP: AtomicI64 = AtomicI64::new(0);

#[derive(Clone)]
pub struct StorybookGenerator {
    projects: ProjectService,
    engines: WideImageEngines,
}

impl StorybookGenerator {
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

    pub fn render_frame(
        &self,
        session: &WorkspaceSession,
        request: StorybookFrameRequest,
    ) -> AppResult<StorybookFrameResult> {
        if request.prompt.trim().is_empty() {
            return Err(AppError::invalid("storybook prompt must not be empty"));
        }
        let project_dir = self
            .projects
            .open(session)?
            .project_dir(request.project_id)?;
        let images = request
            .references
            .iter()
            .map(|path| require_project_file(&project_dir, path))
            .collect::<AppResult<Vec<PathBuf>>>()?;
        let out = StorybookFiles::new(&project_dir).image_path(
            &request.scene_id,
            unique_stamp(),
            IMAGE_EXTENSION,
        )?;
        let image = WideImage {
            engine: request.engine,
            prompt: request.prompt.trim().to_string(),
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
        Ok(StorybookFrameResult {
            path: out.to_string_lossy().into_owned(),
        })
    }

    pub fn render_beat(
        &self,
        session: &WorkspaceSession,
        request: StorybookRenderRequest,
    ) -> AppResult<StorybookChapter> {
        let workspace = StorybookWorkspace::new(self.projects.open(session)?);
        let beat = workspace.beat(request.project_id, &request.chapter_id, request.beat_no)?;
        let book = workspace.lookbook(request.project_id)?;
        let style = project_art_style(self.projects.open(session)?, request.project_id)?;
        let prompt = if request.prompt.trim().is_empty() {
            beat_prompt(&book, &style.prompt(), &beat)
        } else {
            request.prompt
        };
        let frame = self.render_frame(
            session,
            StorybookFrameRequest {
                project_id: request.project_id,
                scene_id: beat.scene_id.clone(),
                engine: request.engine,
                prompt,
                references: beat_references(&book, &beat),
            },
        )?;
        workspace.set_image(
            request.project_id,
            &request.chapter_id,
            request.beat_no,
            Some(frame.path),
        )
    }
}

fn unique_stamp() -> i64 {
    let now = Utc::now().timestamp_millis();
    let next = |last: i64| now.max(last + 1);
    let previous = LAST_STAMP
        .try_update(Ordering::SeqCst, Ordering::SeqCst, |last| Some(next(last)))
        .unwrap_or_else(|last| last);
    next(previous)
}
