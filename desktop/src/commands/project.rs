use crate::commands::_blocking::run_blocking_with;
use crate::commands::_blocking::task_failure;
use crate::commands::_scope::WorkspaceScope;
use crate::features::preproduction::scripting::service::ScriptingWorkspace;
use crate::features::project::catalog::project_catalog;
use crate::features::project::models::ProjectCatalog;
use crate::features::project::models::ProjectInput;
use crate::features::project::models::ProjectModuleState;
use crate::features::project::models::ProjectPatch;
use crate::features::project::models::ProjectResult;
use crate::features::project::models::ProjectSummary;
use crate::features::project::service::ProjectService;
use crate::features::workspace::session::WorkspaceSession;
use crate::models::error::Error;
use crate::models::error::ErrorCode;
use tauri::Manager;
use tauri::Runtime;

pub(crate) async fn run_blocking<R, T, C, F>(app: WorkspaceScope<R>, job: F) -> Result<T, Error<C>>
where
    R: Runtime,
    T: Send + 'static,
    C: ErrorCode + Send + 'static,
    F: FnOnce(&ProjectService, &WorkspaceSession) -> Result<T, Error<C>> + Send + 'static,
{
    run_blocking_with(app, task_failure, move |app| {
        let service = app.state::<ProjectService>();
        job(&service, app.session())
    })
    .await
}

#[tauri::command]
pub fn project_catalog_get() -> ProjectCatalog {
    project_catalog()
}

#[tauri::command]
pub async fn project_list<R: Runtime>(
    app: WorkspaceScope<R>,
) -> ProjectResult<Vec<ProjectSummary>> {
    run_blocking(app, |service, session| service.open(session)?.list()).await
}

#[tauri::command]
pub async fn project_create<R: Runtime>(
    app: WorkspaceScope<R>,
    input: ProjectInput,
) -> ProjectResult<ProjectSummary> {
    run_blocking(app, move |service, session| {
        service.open(session)?.create(input)
    })
    .await
}

#[tauri::command]
pub async fn project_duplicate<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
    name: String,
) -> ProjectResult<ProjectSummary> {
    run_blocking(app, move |service, session| {
        service.open(session)?.duplicate(id, &name)
    })
    .await
}

#[tauri::command]
pub async fn project_update<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
    patch: ProjectPatch,
) -> ProjectResult<ProjectSummary> {
    run_blocking(app, move |service, session| {
        service.open(session)?.update(id, patch)
    })
    .await
}

#[tauri::command]
pub async fn project_archive<R: Runtime>(
    app: WorkspaceScope<R>,
    ids: Vec<i64>,
    archived: bool,
) -> ProjectResult<()> {
    run_blocking(app, move |service, session| {
        service.open(session)?.archive(&ids, archived)
    })
    .await
}

#[tauri::command]
pub async fn project_delete<R: Runtime>(
    app: WorkspaceScope<R>,
    ids: Vec<i64>,
) -> ProjectResult<usize> {
    run_blocking(app, move |service, session| {
        service.open(session)?.delete(&ids)
    })
    .await
}

#[tauri::command]
pub async fn project_open<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
) -> ProjectResult<ProjectSummary> {
    run_blocking(app, move |service, session| {
        service.open(session)?.open_project(id)
    })
    .await
}

#[tauri::command]
pub async fn project_cover_get<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
) -> ProjectResult<Option<String>> {
    run_blocking(app, move |service, session| {
        service.open(session)?.cover_get(id)
    })
    .await
}

#[tauri::command]
pub async fn project_cover_set<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
    data_url: String,
) -> ProjectResult<ProjectSummary> {
    run_blocking(app, move |service, session| {
        service.open(session)?.cover_set(id, &data_url)
    })
    .await
}

#[tauri::command]
pub async fn project_cover_clear<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
) -> ProjectResult<ProjectSummary> {
    run_blocking(app, move |service, session| {
        service.open(session)?.cover_clear(id)
    })
    .await
}

#[tauri::command]
pub async fn project_modules<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
) -> ProjectResult<Vec<ProjectModuleState>> {
    run_blocking(app, move |service, session| {
        Ok(ScriptingWorkspace::new(service.open(session)?).modules(project_id)?)
    })
    .await
}

#[tauri::command]
pub async fn project_image_count<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
) -> ProjectResult<u64> {
    run_blocking(app, move |service, session| {
        service.open(session)?.image_count(project_id)
    })
    .await
}

command_set!(
    project_catalog_get,
    project_list,
    project_create,
    project_duplicate,
    project_update,
    project_archive,
    project_delete,
    project_open,
    project_cover_get,
    project_cover_set,
    project_cover_clear,
    project_modules,
    project_image_count,
);

#[cfg(test)]
#[path = "../../test/commands/project.test.rs"]
mod tests;
