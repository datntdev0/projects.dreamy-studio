use crate::features::browser::service::BrowserSessionService;
use crate::features::production::canvas::files::CanvasFiles;
use crate::features::pipeline::codex_image::CodexImageGenerator;
use crate::features::pipeline::jobs::image::WideImage;
use crate::features::pipeline::jobs::image::WideImageEngines;
use crate::features::pipeline::jobs::image::outcome_failure;
use crate::features::pipeline::log::RunLog;
use crate::features::project::service::ProjectService;
use crate::features::storyboard::files::StoryboardFiles;
use crate::features::storyboard::models::StoryboardRenderRequest;
use crate::features::storyboard::models::StoryboardRenderResult;
use crate::features::storyboard::prompt::storyboard_prompt;
use crate::features::storyboard::rules::require_characters;
use crate::features::storyboard::rules::require_description;
use crate::features::storyboard::rules::require_scene_id;
use crate::features::storyboard::service::StoryboardWorkspace;
use crate::features::storyboard::service::cut_into_frames;
use crate::features::workspace::session::WorkspaceSession;
use crate::models::error::AppResult;
use chrono::Utc;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;

const TASK_LABEL: &str = "storyboard sheet";

#[derive(Clone)]
pub struct StoryboardGenerator {
    projects: ProjectService,
    engines: WideImageEngines,
}

impl StoryboardGenerator {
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
        request: StoryboardRenderRequest,
    ) -> AppResult<StoryboardRenderResult> {
        require_scene_id(&request.scene_id)?;
        require_description(&request.description)?;
        require_characters(&request.characters)?;
        let (project_dir, engine) = self.workspace(session)?.engine(request.project_id)?;
        let files = StoryboardFiles::new(&project_dir);
        let images = files.reference_images()?;
        let out = files.sheet_path(&request.scene_id, Utc::now().timestamp_millis())?;
        let image = WideImage {
            engine,
            prompt: sheet_prompt(&request),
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
        let frames = cut_into_frames(&files, &request.scene_id, &out)?;
        Ok(StoryboardRenderResult {
            sheet: out.to_string_lossy().into_owned(),
            frames,
        })
    }

    fn workspace(&self, session: &WorkspaceSession) -> AppResult<StoryboardWorkspace> {
        Ok(StoryboardWorkspace::new(self.projects.open(session)?))
    }
}

fn sheet_prompt(request: &StoryboardRenderRequest) -> String {
    if request.prompt.trim().is_empty() {
        storyboard_prompt(&request.description, &request.characters)
    } else {
        request.prompt.trim().to_string()
    }
}
