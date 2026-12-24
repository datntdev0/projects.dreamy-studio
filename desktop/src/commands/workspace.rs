use crate::commands::_scope::WorkspaceScope;
use crate::features::pipeline::executor::PipelineExecutor;
use crate::features::workspace::load::CancelOutcome;
use crate::features::workspace::load::EnterOutcome;
use crate::features::workspace::load::LoadError;
use crate::features::workspace::load::LoadErrorCode;
use crate::features::workspace::load::LoadEvent;
use crate::features::workspace::load::LoadEventSink;
use crate::features::workspace::load::LoadOutcome;
use crate::features::workspace::load::LoadRequest;
use crate::features::workspace::load::LoadStep;
use crate::features::workspace::loader::WorkspaceLoader;
use crate::features::workspace::service::RecentWorkspaceView;
use crate::features::workspace::service::WorkspaceService;
use crate::features::workspace::session::CurrentWorkspace;
use crate::features::workspace::session::WorkspaceSession;
use crate::features::workspace::sessions::WorkspaceSessions;
use std::path::Path;
use tauri::AppHandle;
use tauri::Manager;
use tauri::Runtime;
use tauri::WebviewWindow;
use tauri::async_runtime::spawn_blocking;
use tauri::ipc::Channel;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_dialog::FilePath;

pub const MAIN_WINDOW_LABEL: &str = "main";
const PRODUCT_NAME: &str = "Dreamy Studio";

pub trait EventTarget {
    fn deliver(&self, event: LoadEvent) -> Result<(), String>;
}

impl EventTarget for Channel<LoadEvent> {
    fn deliver(&self, event: LoadEvent) -> Result<(), String> {
        self.send(event).map_err(|error| error.to_string())
    }
}

pub struct ChannelSink<T: EventTarget> {
    target: T,
}

impl<T: EventTarget> ChannelSink<T> {
    pub fn new(target: T) -> Self {
        Self { target }
    }
}

impl<T: EventTarget> LoadEventSink for ChannelSink<T> {
    fn emit(&self, event: LoadEvent) {
        if let Err(error) = self.target.deliver(event) {
            eprintln!("cannot forward load event: {error}");
        }
    }
}

pub fn window_title(name: &str) -> String {
    format!("{name} \u{2014} {PRODUCT_NAME}")
}

pub fn entered_title(outcome: &EnterOutcome) -> Option<String> {
    match outcome {
        EnterOutcome::Entered { name, .. } => Some(window_title(name)),
        EnterOutcome::Cancelled => None,
    }
}

pub fn picked_path(picked: Option<FilePath>) -> Option<String> {
    let path = picked?.into_path().ok()?;
    Some(path.to_string_lossy().into_owned())
}

pub fn task_failure(step: LoadStep, error: tauri::Error) -> LoadError {
    LoadError::new(step, LoadErrorCode::DbIo, error.to_string())
}

pub fn close_window<R: Runtime>(app: &AppHandle<R>, window: &str) {
    let Some(sessions) = app.try_state::<WorkspaceSessions>() else {
        return;
    };
    if let Some(session) = sessions.close(window) {
        session.cancel();
        cancel_left_runs(app, window, &session);
    }
}

fn cancel_left_runs<R: Runtime>(app: &AppHandle<R>, window: &str, session: &WorkspaceSession) {
    let Some(executor) = app.try_state::<PipelineExecutor>() else {
        return;
    };
    let Some(left) = session.current() else {
        return;
    };
    if !app
        .state::<WorkspaceSessions>()
        .is_open_elsewhere(window, &left.path)
    {
        executor.cancel_workspace(Path::new(&left.path));
    }
}

fn list_recent<R: Runtime>(app: &WorkspaceScope<R>) -> Vec<RecentWorkspaceView> {
    app.state::<WorkspaceService>()
        .recent_list_for(app.session().current().as_ref())
}

fn delete_workspace<R: Runtime>(app: &AppHandle<R>, path: &str) -> Result<(), String> {
    if app.state::<WorkspaceSessions>().find(path).is_some() {
        return Err("The active workspace cannot be deleted.".to_string());
    }
    app.state::<WorkspaceService>().delete_workspace(path)
}

fn has_live_runs<R: Runtime>(app: &AppHandle<R>, path: &str) -> bool {
    app.try_state::<PipelineExecutor>()
        .is_some_and(|executor| executor.has_runs(Path::new(path)))
}

fn load_workspace_blocking<R: Runtime>(
    app: &WorkspaceScope<R>,
    request: LoadRequest,
    sink: &dyn LoadEventSink,
) -> Result<LoadOutcome, LoadError> {
    let request = LoadRequest {
        has_live_runs: has_live_runs(app, &request.path),
        ..request
    };
    app.state::<WorkspaceLoader>()
        .load(app.session(), request, sink)
}

fn enter_workspace_blocking<R: Runtime>(
    app: &WorkspaceScope<R>,
) -> Result<EnterOutcome, LoadError> {
    app.state::<WorkspaceLoader>().enter(app.session())
}

async fn enter_workspace<R: Runtime>(
    app: WorkspaceScope<R>,
    window: WebviewWindow<R>,
) -> Result<EnterOutcome, LoadError> {
    cancel_left_runs(&app, window.label(), app.session());
    let task = spawn_blocking(move || enter_workspace_blocking(&app));
    let outcome = match task.await {
        Ok(result) => result?,
        Err(error) => return Err(task_failure(LoadStep::Folder, error)),
    };
    if let Some(title) = entered_title(&outcome)
        && let Err(error) = window.set_title(&title)
    {
        eprintln!("cannot set window title: {error}");
    }
    Ok(outcome)
}

#[tauri::command]
pub async fn recent_list<R: Runtime>(app: WorkspaceScope<R>) -> Vec<RecentWorkspaceView> {
    spawn_blocking(move || list_recent(&app))
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn recent_remove<R: Runtime>(app: AppHandle<R>, path: String) -> Result<(), String> {
    spawn_blocking(move || app.state::<WorkspaceService>().remove_recent(&path))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn workspace_measure<R: Runtime>(app: AppHandle<R>, path: String) -> u64 {
    spawn_blocking(move || app.state::<WorkspaceService>().measure(&path))
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn workspace_delete<R: Runtime>(app: AppHandle<R>, path: String) -> Result<(), String> {
    spawn_blocking(move || delete_workspace(&app, &path))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn folder_pick<R: Runtime>(app: AppHandle<R>) -> Option<String> {
    spawn_blocking(move || picked_path(app.dialog().file().blocking_pick_folder()))
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn workspace_load<R: Runtime>(
    app: WorkspaceScope<R>,
    path: String,
    relocate_from: Option<String>,
    channel: Channel<LoadEvent>,
) -> Result<LoadOutcome, LoadError> {
    spawn_blocking(move || {
        load_workspace_blocking(
            &app,
            LoadRequest::new(path, relocate_from),
            &ChannelSink::new(channel),
        )
    })
    .await
    .unwrap_or_else(|error| Err(task_failure(LoadStep::Folder, error)))
}

#[tauri::command]
pub async fn workspace_cancel<R: Runtime>(app: WorkspaceScope<R>) -> CancelOutcome {
    app.session().cancel()
}

#[tauri::command]
pub async fn workspace_enter<R: Runtime>(
    app: WorkspaceScope<R>,
    window: WebviewWindow<R>,
) -> Result<EnterOutcome, LoadError> {
    enter_workspace(app, window).await
}

#[tauri::command]
pub async fn workspace_is_current<R: Runtime>(app: WorkspaceScope<R>, path: String) -> bool {
    app.session().is_current(&path)
}

#[tauri::command]
pub async fn workspace_current<R: Runtime>(app: WorkspaceScope<R>) -> Option<CurrentWorkspace> {
    app.session().current()
}

command_set!(
    recent_list,
    recent_remove,
    workspace_measure,
    workspace_delete,
    folder_pick,
    workspace_load,
    workspace_cancel,
    workspace_enter,
    workspace_current,
    workspace_is_current,
);
