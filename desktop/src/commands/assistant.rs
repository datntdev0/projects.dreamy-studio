use crate::commands::blocking::run_blocking_with;
use crate::features::assistant::models::AssistantError;
use crate::features::assistant::models::AssistantEvent;
use crate::features::assistant::models::AssistantEventSink;
use crate::features::assistant::models::AssistantResult;
use crate::features::assistant::models::AssistantScope;
use crate::features::assistant::models::AssistantSession;
use crate::features::assistant::models::AssistantSessionSummary;
use crate::features::assistant::service::AssistantService;
use crate::features::novel::knowledge::service::KnowledgeService;
use crate::features::novel::models::NovelError;
use crate::features::novel::service::NovelService;
use crate::features::novel::translation::service::TranslationService;
use crate::features::pipeline::usage::QuotaSnapshot;
use crate::features::project::models::ProjectError;
use crate::features::project::service::ProjectService;
use crate::features::workspace::session::WorkspaceSession;
use crate::mcp::provider::SourceServices;
use crate::mcp::provider::build_sources;
use std::sync::Arc;
use tauri::AppHandle;
use tauri::Manager;
use tauri::Runtime;
use tauri::ipc::Channel;

pub struct ChannelSink(pub Channel<AssistantEvent>);

impl AssistantEventSink for ChannelSink {
    fn emit(&self, event: AssistantEvent) {
        let _ = self.0.send(event);
    }
}

pub fn list_sessions(
    service: &AssistantService,
    session: &WorkspaceSession,
) -> AssistantResult<Vec<AssistantSessionSummary>> {
    service.open(session)?.list()
}

pub fn get_session(
    service: &AssistantService,
    session: &WorkspaceSession,
    id: &str,
) -> AssistantResult<AssistantSession> {
    service.open(session)?.get(id)
}

pub fn create_session(
    service: &AssistantService,
    novels: &NovelService,
    projects: &ProjectService,
    session: &WorkspaceSession,
    scope: AssistantScope,
) -> AssistantResult<AssistantSession> {
    let workspace = service.open(session)?;
    let novel_source = novels.open(session).map_err(novel_failure)?;
    let project_source = projects.open(session).map_err(project_failure)?;
    workspace.create(scope, &novel_source, &project_source)
}

pub fn delete_session(
    service: &AssistantService,
    session: &WorkspaceSession,
    id: &str,
) -> AssistantResult<()> {
    service.open(session)?.delete(id)
}

pub struct SendInput<'a> {
    pub session_id: &'a str,
    pub text: &'a str,
}

pub fn send_message(
    service: &AssistantService,
    services: &SourceServices,
    session: &WorkspaceSession,
    input: SendInput,
    sink: Arc<dyn AssistantEventSink>,
) -> AssistantResult<AssistantSession> {
    let workspace = service.open(session)?;
    let sources = build_sources(services, session).map_err(AssistantError::storage)?;
    workspace.send(input.session_id, input.text, sink, &sources)
}

fn novel_failure(error: NovelError) -> AssistantError {
    AssistantError::storage(error.to_string())
}

fn project_failure(error: ProjectError) -> AssistantError {
    AssistantError::storage(error.to_string())
}

fn task_failure(error: tauri::Error) -> AssistantError {
    AssistantError::storage(error.to_string())
}

async fn run_blocking<R: Runtime, T, F>(app: AppHandle<R>, job: F) -> AssistantResult<T>
where
    T: Send + 'static,
    F: FnOnce(&AssistantService, &NovelService, &WorkspaceSession) -> AssistantResult<T>
        + Send
        + 'static,
{
    run_blocking_with(app, task_failure, move |app| {
        let service = app.state::<AssistantService>();
        let novels = app.state::<NovelService>();
        let session = app.state::<WorkspaceSession>();
        job(&service, &novels, &session)
    })
    .await
}

#[tauri::command]
pub async fn assistant_session_list<R: Runtime>(
    app: AppHandle<R>,
) -> AssistantResult<Vec<AssistantSessionSummary>> {
    run_blocking(app, |service, _, session| list_sessions(service, session)).await
}

#[tauri::command]
pub async fn assistant_session_get<R: Runtime>(
    app: AppHandle<R>,
    id: String,
) -> AssistantResult<AssistantSession> {
    run_blocking(app, move |service, _, session| {
        get_session(service, session, &id)
    })
    .await
}

#[tauri::command]
pub async fn assistant_session_create<R: Runtime>(
    app: AppHandle<R>,
    scope: AssistantScope,
) -> AssistantResult<AssistantSession> {
    let handle = app.clone();
    run_blocking(app, move |service, novels, session| {
        let projects = handle.state::<ProjectService>();
        create_session(service, novels, &projects, session, scope)
    })
    .await
}

#[tauri::command]
pub async fn assistant_message_send<R: Runtime>(
    app: AppHandle<R>,
    session_id: String,
    text: String,
    on_event: Channel<AssistantEvent>,
) -> AssistantResult<AssistantSession> {
    let sink: Arc<dyn AssistantEventSink> = Arc::new(ChannelSink(on_event));
    let handle = app.clone();
    run_blocking(app, move |service, novels, session| {
        let knowledge = handle.state::<KnowledgeService>();
        let translation = handle.state::<TranslationService>();
        let projects = handle.state::<ProjectService>();
        let services = SourceServices {
            novels,
            knowledge: &knowledge,
            translation: &translation,
            projects: &projects,
        };
        let input = SendInput {
            session_id: &session_id,
            text: &text,
        };
        send_message(service, &services, session, input, sink)
    })
    .await
}

#[tauri::command]
pub async fn assistant_session_delete<R: Runtime>(
    app: AppHandle<R>,
    id: String,
) -> AssistantResult<()> {
    run_blocking(app, move |service, _, session| {
        delete_session(service, session, &id)
    })
    .await
}

#[tauri::command]
pub async fn assistant_quota_get<R: Runtime>(
    app: AppHandle<R>,
) -> AssistantResult<Option<QuotaSnapshot>> {
    run_blocking(app, |service, _, _| Ok(service.quota())).await
}

command_set!(
    assistant_session_list,
    assistant_session_get,
    assistant_session_create,
    assistant_message_send,
    assistant_session_delete,
    assistant_quota_get,
);
