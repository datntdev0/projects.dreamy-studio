use crate::commands::_blocking::run_blocking_with;
use crate::commands::_blocking::task_failure;
use crate::commands::pipeline::JobRequest;
use crate::commands::pipeline::start_limited_pipeline;
use crate::commands::preproduction_lookbook::emit_lookbook_changed;
use crate::commands::preproduction_scripting::emit_scripting_changed;
use crate::commands::production_storybook::emit_storybook_changed;
use crate::container::AppContainer;
use crate::features::library::models::LibraryVoice;
use crate::features::library::service::LibraryService;
use crate::features::novel::knowledge::service::KnowledgeService;
use crate::features::novel::service::NovelService;
use crate::features::novel::translation::service::TranslationService;
use crate::features::pipeline::executor::PipelineExecutor;
use crate::features::pipeline::job::JobRegistry;
use crate::features::preproduction::lookbook::models::LookbookGenerateRequest;
use crate::features::preproduction::lookbook::models::LookbookImage;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::preproduction::lookbook::render::LookbookGenerator;
use crate::features::production::storybook::models::StorybookFrameRequest;
use crate::features::production::storybook::models::StorybookFrameResult;
use crate::features::production::storybook::render::StorybookGenerator;
use crate::features::project::service::ProjectService;
use crate::features::project::service::ProjectWorkspace;
use crate::features::settings::repository::SettingsRepository;
use crate::features::workflow::host::PipelineRequest;
use crate::features::workflow::host::WorkflowHost;
use crate::features::workflow::models::ControlAction;
use crate::features::workflow::models::ControlTarget;
use crate::features::workflow::models::Narration;
use crate::features::workflow::models::ReviewDecision;
use crate::features::workflow::models::WorkflowEvent;
use crate::features::workflow::models::WorkflowMode;
use crate::features::workflow::models::WorkflowRun;
use crate::features::workflow::models::WorkflowSink;
use crate::features::workflow::models::WorkflowStartRequest;
use crate::features::workflow::models::WorkflowStep;
use crate::features::workflow::models::WorkflowTemplate;
use crate::features::workflow::service::WorkflowService;
use crate::features::workflow::service::WorkflowWorkspace;
use crate::features::workspace::session::WorkspaceSession;
use crate::mcp::provider::SourceServices;
use crate::mcp::provider::build_sources;
use crate::mcp::sources::Sources;
use crate::models::error::AppResult;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::AppHandle;
use tauri::Manager;
use tauri::Runtime;
use tauri::ipc::Channel;

pub struct AppWorkflowHost<R: Runtime>(pub AppHandle<R>);

impl<R: Runtime> WorkflowHost for AppWorkflowHost<R> {
    fn workspace_dir(&self) -> Option<PathBuf> {
        let session = self.0.state::<WorkspaceSession>();
        session.current().map(|current| PathBuf::from(current.path))
    }

    fn projects(&self) -> AppResult<ProjectWorkspace> {
        let session = self.0.state::<WorkspaceSession>();
        Ok(self.0.state::<ProjectService>().open(&session)?)
    }

    fn sources(&self) -> Result<Sources, String> {
        let novels = self.0.state::<NovelService>();
        let knowledge = self.0.state::<KnowledgeService>();
        let translation = self.0.state::<TranslationService>();
        let projects = self.0.state::<ProjectService>();
        let services = SourceServices {
            novels: &novels,
            knowledge: &knowledge,
            translation: &translation,
            projects: &projects,
        };
        build_sources(&services, &self.0.state::<WorkspaceSession>())
    }

    fn settings(&self) -> SettingsRepository {
        self.0.state::<AppContainer>().settings_repository()
    }

    fn voices(&self) -> Result<Vec<LibraryVoice>, String> {
        let session = self.0.state::<WorkspaceSession>();
        self.0
            .state::<LibraryService>()
            .open(&session)
            .and_then(|library| library.voice_list())
            .map_err(|error| error.detail)
    }

    fn start_pipeline(&self, request: PipelineRequest) -> Result<i64, String> {
        let session = self.0.state::<WorkspaceSession>();
        let job = JobRequest {
            kind: Some(request.kind.to_string()),
            project_id: Some(request.project_id),
            params: Some(request.params),
            ..JobRequest::default()
        };
        start_limited_pipeline(
            &self.0,
            &self.0.state::<PipelineExecutor>(),
            &self.0.state::<JobRegistry>(),
            &session,
            job,
            request.tasks,
            request.sink,
        )
        .map(|snapshot| snapshot.id)
        .map_err(|error| error.detail)
    }

    fn cancel_pipeline(&self, pipeline_id: i64) {
        self.0
            .state::<PipelineExecutor>()
            .cancel_pipeline(pipeline_id);
    }

    fn render_lookbook(&self, request: LookbookGenerateRequest) -> AppResult<LookbookImage> {
        let session = self.0.state::<WorkspaceSession>();
        self.0
            .state::<LookbookGenerator>()
            .render(&session, request)
    }

    fn render_frame(&self, request: StorybookFrameRequest) -> AppResult<StorybookFrameResult> {
        let session = self.0.state::<WorkspaceSession>();
        self.0
            .state::<StorybookGenerator>()
            .render_frame(&session, request)
    }

    fn scripting_changed(&self, project_id: i64) {
        emit_scripting_changed(&self.0, project_id);
    }

    fn lookbook_changed(&self, project_id: i64) {
        emit_lookbook_changed(&self.0, project_id);
    }

    fn storybook_changed(&self, project_id: i64) {
        emit_storybook_changed(&self.0, project_id);
    }
}

pub struct ChannelSink(pub Channel<WorkflowEvent>);

impl WorkflowSink for ChannelSink {
    fn deliver(&self, event: WorkflowEvent) -> bool {
        self.0.send(event).is_ok()
    }
}

async fn run_blocking<R: Runtime, T, F>(app: AppHandle<R>, job: F) -> AppResult<T>
where
    T: Send + 'static,
    F: FnOnce(&WorkflowWorkspace) -> AppResult<T> + Send + 'static,
{
    run_blocking_with(app, task_failure, move |app| {
        let workspace = app.state::<WorkflowService>().open()?;
        job(&workspace)
    })
    .await
}

#[tauri::command]
pub async fn workflow_run_list<R: Runtime>(app: AppHandle<R>) -> AppResult<Vec<WorkflowRun>> {
    run_blocking(app, WorkflowWorkspace::list).await
}

#[tauri::command]
pub async fn workflow_history_clear<R: Runtime>(app: AppHandle<R>) -> AppResult<usize> {
    run_blocking(app, WorkflowWorkspace::clear_history).await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn workflow_run_start<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    template: WorkflowTemplate,
    mode: WorkflowMode,
    overwrite: bool,
    max_attempts: u32,
    chapter_ids: Vec<String>,
    beat_seconds: u32,
    narration: Narration,
    heading: bool,
    pause: bool,
    lookbook_kinds: Vec<LookbookKind>,
    steps: Vec<WorkflowStep>,
    gates: Vec<WorkflowStep>,
) -> AppResult<WorkflowRun> {
    let request = WorkflowStartRequest {
        project_id,
        template,
        mode,
        overwrite,
        max_attempts,
        chapter_ids,
        beat_seconds,
        narration,
        heading,
        pause,
        lookbook_kinds,
        steps,
        gates,
    };
    run_blocking(app, move |workspace| workspace.start(request)).await
}

#[tauri::command]
pub async fn workflow_run_control<R: Runtime>(
    app: AppHandle<R>,
    run_id: i64,
    action: ControlAction,
    step: Option<WorkflowStep>,
    task_id: Option<String>,
) -> AppResult<WorkflowRun> {
    let target = ControlTarget { step, task_id };
    run_blocking(app, move |workspace| {
        workspace.control(run_id, action, target)
    })
    .await
}

#[tauri::command]
pub async fn workflow_review_resolve<R: Runtime>(
    app: AppHandle<R>,
    run_id: i64,
    review_id: i64,
    decision: ReviewDecision,
) -> AppResult<WorkflowRun> {
    run_blocking(app, move |workspace| {
        workspace.resolve(run_id, review_id, decision)
    })
    .await
}

#[tauri::command]
pub fn workflow_run_subscribe<R: Runtime>(app: AppHandle<R>, on_event: Channel<WorkflowEvent>) {
    app.state::<WorkflowService>()
        .subscribe(Arc::new(ChannelSink(on_event)));
}

command_set!(
    workflow_run_list,
    workflow_run_start,
    workflow_run_control,
    workflow_review_resolve,
    workflow_run_subscribe,
    workflow_history_clear,
);
