use crate::commands::_scope::WorkspaceScope;
use crate::features::workspace::sessions::WorkspaceSessions;
use serde::Serialize;
use tauri::Emitter;
use tauri::EventTarget;
use tauri::Manager;
use tauri::Runtime;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProjectChanged {
    project_id: i64,
}

pub fn emit_project_changed<R: Runtime>(app: &WorkspaceScope<R>, event: &str, project_id: i64) {
    let Some(workspace) = app.session().current() else {
        return;
    };
    let sessions = app.state::<WorkspaceSessions>();
    let _ = app.emit_filter(
        event,
        ProjectChanged { project_id },
        |target| matches!(target, EventTarget::WebviewWindow { label } if sessions.is_open_in(label, &workspace.path)),
    );
}
