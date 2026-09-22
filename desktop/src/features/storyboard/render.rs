use crate::features::browser::service::BrowserSessionService;
use crate::features::canvas::files::CanvasFiles;
use crate::features::pipeline::codex_image::CodexImageGenerator;
use crate::features::pipeline::jobs::image::WideImage;
use crate::features::pipeline::jobs::image::WideImageEngines;
use crate::features::pipeline::jobs::image::outcome_failure;
use crate::features::pipeline::log::RunLog;
use crate::features::project::models::ProjectResult;
use crate::features::project::service::ProjectService;
use crate::features::settings::repository::SettingsRepository;
use crate::features::storyboard::composer::SceneComposer;
use crate::features::storyboard::files::StoryboardFiles;
use crate::features::storyboard::models::StoryboardComposeRequest;
use crate::features::storyboard::models::StoryboardRenderRequest;
use crate::features::storyboard::models::StoryboardRenderResult;
use crate::features::storyboard::rules::require_panels;
use crate::features::storyboard::rules::require_prompt;
use crate::features::storyboard::rules::require_scene_id;
use crate::features::storyboard::service::StoryboardWorkspace;
use crate::features::storyboard::service::cut_into_frames;
use crate::features::workspace::session::WorkspaceSession;
use chrono::Utc;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;

const TASK_LABEL: &str = "storyboard sheet";

#[derive(Clone)]
pub struct StoryboardGenerator {
    projects: ProjectService,
    engines: WideImageEngines,
    composer: SceneComposer,
}

impl StoryboardGenerator {
    pub fn new(
        projects: ProjectService,
        browser: Arc<BrowserSessionService>,
        codex: CodexImageGenerator,
        repository: SettingsRepository,
    ) -> Self {
        Self {
            projects,
            engines: WideImageEngines::new(browser, codex),
            composer: SceneComposer::new(repository),
        }
    }

    pub fn compose(
        &self,
        session: &WorkspaceSession,
        request: StoryboardComposeRequest,
    ) -> ProjectResult<String> {
        require_scene_id(&request.scene_id)?;
        let style = self.workspace(session)?.style(request.project_id)?;
        self.composer.compose(style.as_ref(), &request)
    }

    pub fn render(
        &self,
        session: &WorkspaceSession,
        request: StoryboardRenderRequest,
    ) -> ProjectResult<StoryboardRenderResult> {
        require_scene_id(&request.scene_id)?;
        require_prompt(&request.prompt)?;
        require_panels(request.panels)?;
        let (project_dir, engine) = self.workspace(session)?.engine(request.project_id)?;
        let files = StoryboardFiles::new(&project_dir);
        let out = files.sheet_path(&request.scene_id, Utc::now().timestamp_millis())?;
        let image = WideImage {
            engine,
            prompt: request.prompt,
            images: Vec::new(),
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
        let frames = cut_into_frames(&files, &request.scene_id, &out, request.panels)?;
        Ok(StoryboardRenderResult {
            sheet: out.to_string_lossy().into_owned(),
            frames,
        })
    }

    fn workspace(&self, session: &WorkspaceSession) -> ProjectResult<StoryboardWorkspace> {
        Ok(StoryboardWorkspace::new(self.projects.open(session)?))
    }
}
