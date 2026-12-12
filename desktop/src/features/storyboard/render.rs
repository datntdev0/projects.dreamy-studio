use crate::features::browser::service::BrowserSessionService;
use crate::features::pipeline::codex_image::CodexImageGenerator;
use crate::features::pipeline::jobs::image::WideImage;
use crate::features::pipeline::jobs::image::WideImageEngines;
use crate::features::pipeline::jobs::image::outcome_failure;
use crate::features::pipeline::log::RunLog;
use crate::features::preproduction::lookbook::files::require_project_file;
use crate::features::production::canvas::files::CanvasFiles;
use crate::features::project::service::ProjectService;
use crate::features::storyboard::files::StoryboardFiles;
use crate::features::storyboard::models::HifiGenerateRequest;
use crate::features::storyboard::models::HifiGenerateResult;
use crate::features::storyboard::models::StoryboardRenderRequest;
use crate::features::storyboard::models::StoryboardRenderResult;
use crate::features::storyboard::prompt::storyboard_prompt;
use crate::features::storyboard::rules::require_characters;
use crate::features::storyboard::rules::require_description;
use crate::features::storyboard::rules::require_prompt;
use crate::features::storyboard::rules::require_references;
use crate::features::storyboard::rules::require_scene_id;
use crate::features::storyboard::service::StoryboardWorkspace;
use crate::features::storyboard::service::cut_into_frames;
use crate::features::workspace::session::WorkspaceSession;
use crate::models::error::AppResult;
use chrono::Utc;
use std::path::Path;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::AtomicI64;
use std::sync::atomic::Ordering;

const TASK_LABEL: &str = "storyboard sheet";
const HIFI_TASK_LABEL: &str = "storyboard hi-fi frame";

static LAST_HIFI_STAMP: AtomicI64 = AtomicI64::new(0);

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
        let mut images = files.reference_images()?;
        images.extend(project_files(&project_dir, &request.references)?);
        let out = files.sheet_path(&request.scene_id, Utc::now().timestamp_millis())?;
        let image = WideImage {
            engine,
            prompt: sheet_prompt(&request),
            images,
            out: out.clone(),
        };
        self.draw(&project_dir, request.project_id, image, TASK_LABEL)?;
        let frames = cut_into_frames(&files, &request.scene_id, &out)?;
        Ok(StoryboardRenderResult {
            sheet: out.to_string_lossy().into_owned(),
            frames,
        })
    }

    pub fn generate_hifi(
        &self,
        session: &WorkspaceSession,
        request: HifiGenerateRequest,
    ) -> AppResult<HifiGenerateResult> {
        require_scene_id(&request.scene_id)?;
        require_prompt(&request.prompt)?;
        require_references(&request.references)?;
        let project_dir = self
            .projects
            .open(session)?
            .project_dir(request.project_id)?;
        let images = project_files(&project_dir, &request.references)?;
        let out = StoryboardFiles::new(&project_dir).hifi_path(
            &request.scene_id,
            request.index,
            unique_hifi_stamp(),
        )?;
        let image = WideImage {
            engine: request.engine,
            prompt: request.prompt.trim().to_string(),
            images,
            out: out.clone(),
        };
        self.draw(&project_dir, request.project_id, image, HIFI_TASK_LABEL)?;
        Ok(HifiGenerateResult {
            path: out.to_string_lossy().into_owned(),
        })
    }

    fn draw(
        &self,
        project_dir: &Path,
        project_id: i64,
        image: WideImage,
        label: &str,
    ) -> AppResult<()> {
        let log = RunLog::none().task(0, label);
        self.engines
            .render(
                &CanvasFiles::new(project_dir),
                project_id,
                image,
                &log,
                &|_| {},
                &AtomicBool::new(false),
            )
            .map_err(outcome_failure)?;
        Ok(())
    }

    fn workspace(&self, session: &WorkspaceSession) -> AppResult<StoryboardWorkspace> {
        Ok(StoryboardWorkspace::new(self.projects.open(session)?))
    }
}

fn unique_hifi_stamp() -> i64 {
    let now = Utc::now().timestamp_millis();
    let next = |last: i64| now.max(last + 1);
    let previous = LAST_HIFI_STAMP
        .try_update(Ordering::SeqCst, Ordering::SeqCst, |last| Some(next(last)))
        .unwrap_or_else(|last| last);
    next(previous)
}

fn project_files(project_dir: &Path, paths: &[String]) -> AppResult<Vec<PathBuf>> {
    paths
        .iter()
        .map(|path| require_project_file(project_dir, path))
        .collect()
}

fn sheet_prompt(request: &StoryboardRenderRequest) -> String {
    if request.prompt.trim().is_empty() {
        storyboard_prompt(&request.description, &request.characters)
    } else {
        request.prompt.trim().to_string()
    }
}
