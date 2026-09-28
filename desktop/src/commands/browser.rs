use crate::commands::_blocking::run_blocking_with;
use crate::features::browser::models::BrowserError;
use crate::features::browser::models::BrowserSessionView;
use crate::features::browser::service::BrowserSessionService;
use crate::features::settings::install::InstallProgress;
use std::sync::Arc;
use tauri::AppHandle;
use tauri::Manager;
use tauri::Runtime;
use tauri::ipc::Channel;

fn task_failure(error: tauri::Error) -> String {
    error.to_string()
}

async fn run_browser<R: Runtime, T, F>(app: AppHandle<R>, job: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce(&BrowserSessionService) -> Result<T, BrowserError> + Send + 'static,
{
    run_blocking_with(app, task_failure, move |app| {
        job(&app.state::<Arc<BrowserSessionService>>()).map_err(|error| error.to_string())
    })
    .await
}

#[tauri::command]
pub async fn browser_session_list<R: Runtime>(
    app: AppHandle<R>,
) -> Result<Vec<BrowserSessionView>, String> {
    run_browser(app, |service| service.list()).await
}

#[tauri::command]
pub async fn browser_session_install<R: Runtime>(
    app: AppHandle<R>,
    id: String,
    on_progress: Channel<InstallProgress>,
) -> Result<BrowserSessionView, String> {
    run_browser(app, move |service| {
        service.install(&id, &|progress| {
            let _ = on_progress.send(progress);
        })
    })
    .await
}

#[tauri::command]
pub async fn browser_session_install_cancel<R: Runtime>(
    app: AppHandle<R>,
    id: String,
) -> Result<(), String> {
    run_browser(app, move |service| service.install_cancel(&id)).await
}

#[tauri::command]
pub async fn browser_session_connect<R: Runtime>(
    app: AppHandle<R>,
    id: String,
) -> Result<BrowserSessionView, String> {
    run_browser(app, move |service| service.connect(&id)).await
}

#[tauri::command]
pub async fn browser_session_check<R: Runtime>(
    app: AppHandle<R>,
    id: String,
) -> Result<BrowserSessionView, String> {
    run_browser(app, move |service| service.check(&id)).await
}

#[tauri::command]
pub async fn browser_session_open_window<R: Runtime>(
    app: AppHandle<R>,
    id: String,
) -> Result<(), String> {
    run_browser(app, move |service| service.open_window(&id)).await
}

#[tauri::command]
pub async fn browser_session_disconnect<R: Runtime>(
    app: AppHandle<R>,
    id: String,
) -> Result<BrowserSessionView, String> {
    run_browser(app, move |service| service.disconnect(&id)).await
}

#[tauri::command]
pub async fn browser_session_show_window_set<R: Runtime>(
    app: AppHandle<R>,
    id: String,
    show: bool,
) -> Result<BrowserSessionView, String> {
    run_browser(app, move |service| service.set_show_window(&id, show)).await
}

command_set!(
    browser_session_list,
    browser_session_install,
    browser_session_install_cancel,
    browser_session_connect,
    browser_session_check,
    browser_session_open_window,
    browser_session_disconnect,
    browser_session_show_window_set,
);
