use crate::commands::_scope::WorkspaceScope;
use crate::commands::project::run_blocking;
use crate::features::production::canvas::models::CanvasGraph;
use crate::features::production::canvas::service::CanvasWorkspace;
use crate::features::project::service::ProjectService;
use crate::features::workspace::session::WorkspaceSession;
use crate::models::error::AppResult;
use serde_json::Value;
use tauri::Runtime;

pub const CANVAS_MEDIA_SCHEME: &str = "dreamy-canvas";

fn canvas(service: &ProjectService, session: &WorkspaceSession) -> AppResult<CanvasWorkspace> {
    Ok(CanvasWorkspace::new(service.open(session)?))
}

pub fn get_canvas(
    service: &ProjectService,
    session: &WorkspaceSession,
    project_id: i64,
) -> AppResult<CanvasGraph> {
    canvas(service, session)?.get(project_id)
}

pub fn save_canvas(
    service: &ProjectService,
    session: &WorkspaceSession,
    project_id: i64,
    graph: CanvasGraph,
) -> AppResult<()> {
    canvas(service, session)?.save(project_id, graph)
}

pub fn canvas_result(
    service: &ProjectService,
    session: &WorkspaceSession,
    project_id: i64,
    node_id: String,
) -> AppResult<Option<Value>> {
    canvas(service, session)?.node_result(project_id, &node_id)
}

#[tauri::command]
pub async fn canvas_get<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
) -> AppResult<CanvasGraph> {
    run_blocking(app, move |service, session| {
        get_canvas(service, session, project_id)
    })
    .await
}

#[tauri::command]
pub async fn canvas_save<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
    graph: CanvasGraph,
) -> AppResult<()> {
    run_blocking(app, move |service, session| {
        save_canvas(service, session, project_id, graph)
    })
    .await
}

#[tauri::command]
pub async fn canvas_node_result<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
    node_id: String,
) -> AppResult<Option<Value>> {
    run_blocking(app, move |service, session| {
        canvas_result(service, session, project_id, node_id)
    })
    .await
}

command_set!(canvas_get, canvas_save, canvas_node_result);
