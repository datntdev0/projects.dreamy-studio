use serde::Serialize;
use tauri::AppHandle;
use tauri::Emitter;
use tauri::Runtime;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProjectChanged {
    project_id: i64,
}

pub fn emit_project_changed<R: Runtime>(app: &AppHandle<R>, event: &str, project_id: i64) {
    let _ = app.emit(event, ProjectChanged { project_id });
}
