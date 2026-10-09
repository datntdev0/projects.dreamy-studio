use crate::commands::_blocking::run_blocking_with;
use crate::commands::preproduction_lookbook::emit_lookbook_changed;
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
use crate::mcp::contract::ActionProposal;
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

pub struct SendInput<'a> {
    pub session_id: &'a str,
    pub text: &'a str,
}

pub struct ActionInput<'a> {
    pub session_id: &'a str,
    pub action_id: &'a str,
}

pub struct RejectInput<'a> {
    pub action: ActionInput<'a>,
    pub note: &'a str,
}

pub enum AssistantInput<'a> {
    Send(SendInput<'a>, Arc<dyn AssistantEventSink>),
    Accept(ActionInput<'a>),
    Reject(RejectInput<'a>, Arc<dyn AssistantEventSink>),
}

pub fn send_message(
    service: &AssistantService,
    services: &SourceServices,
    session: &WorkspaceSession,
    input: AssistantInput,
) -> AssistantResult<AssistantSession> {
    let workspace = service.open(session)?;
    let sources = build_sources(services, session).map_err(AssistantError::storage)?;
    match input {
        AssistantInput::Send(input, sink) => {
            workspace.send(input.session_id, input.text, sink, &sources)
        }
        AssistantInput::Accept(input) => {
            workspace.accept_action(input.session_id, input.action_id, &sources)
        }
        AssistantInput::Reject(input, sink) => workspace.reject_action(
            input.action.session_id,
            input.action.action_id,
            input.note,
            sink,
            &sources,
        ),
    }
}

fn lookbook_project(session: &AssistantSession, action_id: &str) -> Option<i64> {
    let action = session
        .messages
        .iter()
        .flat_map(|message| message.actions.iter())
        .find(|action| action.id == action_id)?;
    match &action.proposal {
        ActionProposal::Lookbook(proposal) => Some(proposal.project_id),
        ActionProposal::Scripting(_) => None,
    }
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

fn send_with_sources<R: Runtime>(
    app: &AppHandle<R>,
    service: &AssistantService,
    novels: &NovelService,
    session: &WorkspaceSession,
    input: AssistantInput,
) -> AssistantResult<AssistantSession> {
    let knowledge = app.state::<KnowledgeService>();
    let translation = app.state::<TranslationService>();
    let projects = app.state::<ProjectService>();
    let services = SourceServices {
        novels,
        knowledge: &knowledge,
        translation: &translation,
        projects: &projects,
    };
    send_message(service, &services, session, input)
}

#[tauri::command]
pub async fn assistant_session_list<R: Runtime>(
    app: AppHandle<R>,
) -> AssistantResult<Vec<AssistantSessionSummary>> {
    run_blocking(app, |service, _, session| service.open(session)?.list()).await
}

#[tauri::command]
pub async fn assistant_session_get<R: Runtime>(
    app: AppHandle<R>,
    id: String,
) -> AssistantResult<AssistantSession> {
    run_blocking(app, move |service, _, session| {
        service.open(session)?.get(&id)
    })
    .await
}

#[tauri::command]
pub async fn assistant_session_create<R: Runtime>(
    app: AppHandle<R>,
    scope: AssistantScope,
) -> AssistantResult<AssistantSession> {
    run_blocking(app.clone(), move |service, novels, session| {
        create_session(service, novels, &app.state(), session, scope)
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
    run_blocking(app.clone(), move |service, novels, session| {
        send_with_sources(
            &app,
            service,
            novels,
            session,
            AssistantInput::Send(
                SendInput {
                    session_id: &session_id,
                    text: &text,
                },
                Arc::new(ChannelSink(on_event)),
            ),
        )
    })
    .await
}

#[tauri::command]
pub async fn assistant_action_accept<R: Runtime>(
    app: AppHandle<R>,
    session_id: String,
    action_id: String,
) -> AssistantResult<AssistantSession> {
    let handle = app.clone();
    let accepted = action_id.clone();
    let session = run_blocking(app.clone(), move |service, novels, session| {
        send_with_sources(
            &app,
            service,
            novels,
            session,
            AssistantInput::Accept(ActionInput {
                session_id: &session_id,
                action_id: &action_id,
            }),
        )
    })
    .await?;
    if let Some(project_id) = lookbook_project(&session, &accepted) {
        emit_lookbook_changed(&handle, project_id);
    }
    Ok(session)
}

#[tauri::command]
pub async fn assistant_action_reject<R: Runtime>(
    app: AppHandle<R>,
    session_id: String,
    action_id: String,
    note: String,
    on_event: Channel<AssistantEvent>,
) -> AssistantResult<AssistantSession> {
    run_blocking(app.clone(), move |service, novels, session| {
        send_with_sources(
            &app,
            service,
            novels,
            session,
            AssistantInput::Reject(
                RejectInput {
                    action: ActionInput {
                        session_id: &session_id,
                        action_id: &action_id,
                    },
                    note: &note,
                },
                Arc::new(ChannelSink(on_event)),
            ),
        )
    })
    .await
}

#[tauri::command]
pub async fn assistant_session_delete<R: Runtime>(
    app: AppHandle<R>,
    id: String,
) -> AssistantResult<()> {
    run_blocking(app, move |service, _, session| {
        service.open(session)?.delete(&id)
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
    assistant_action_accept,
    assistant_action_reject,
    assistant_session_delete,
    assistant_quota_get,
);
