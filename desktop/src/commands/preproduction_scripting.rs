use crate::commands::project::run_blocking;
use crate::features::preproduction::scripting::models::CastCandidate;
use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::models::Script;
use crate::features::preproduction::scripting::models::ScriptUnit;
use crate::features::preproduction::scripting::service::ScriptingWorkspace;
use crate::features::project::service::ProjectService;
use crate::features::workspace::session::WorkspaceSession;
use crate::models::error::AppResult;
use serde::Serialize;
use tauri::AppHandle;
use tauri::Emitter;
use tauri::Runtime;

const SCRIPTING_CHANGED_EVENT: &str = "scripting-changed";

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ScriptingChanged {
    project_id: i64,
}

fn scripting(
    service: &ProjectService,
    session: &WorkspaceSession,
) -> AppResult<ScriptingWorkspace> {
    Ok(ScriptingWorkspace::new(service.open(session)?))
}

#[tauri::command]
pub async fn preproduction_scripting_get<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
) -> AppResult<Option<Script>> {
    run_blocking(app, move |service, session| {
        scripting(service, session)?.get(project_id)
    })
    .await
}

#[tauri::command]
pub async fn preproduction_scripting_create<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    script: Script,
) -> AppResult<Script> {
    run_blocking(app, move |service, session| {
        scripting(service, session)?.create_if_missing(project_id, script)
    })
    .await
}

#[tauri::command]
pub async fn preproduction_scripting_save<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    script: Script,
) -> AppResult<()> {
    run_blocking(app, move |service, session| {
        scripting(service, session)?.save(project_id, script)
    })
    .await
}

#[tauri::command]
pub async fn preproduction_scripting_unit_save<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    unit: ScriptUnit,
) -> AppResult<ScriptUnit> {
    run_blocking(app, move |service, session| {
        scripting(service, session)?.unit_save(project_id, unit)
    })
    .await
}

#[tauri::command]
pub async fn preproduction_scripting_cast_add<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    name: String,
) -> AppResult<Vec<CastMember>> {
    run_blocking(app, move |service, session| {
        scripting(service, session)?.cast_add(project_id, &name)
    })
    .await
}

#[tauri::command]
pub async fn preproduction_scripting_cast_rename<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    id: String,
    name: String,
) -> AppResult<Vec<CastMember>> {
    run_blocking(app, move |service, session| {
        scripting(service, session)?.cast_rename(project_id, &id, &name)
    })
    .await
}

#[tauri::command]
pub async fn preproduction_scripting_cast_remove<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    id: String,
) -> AppResult<Vec<CastMember>> {
    run_blocking(app, move |service, session| {
        scripting(service, session)?.cast_remove(project_id, &id)
    })
    .await
}

#[tauri::command]
pub async fn preproduction_scripting_cast_import<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    candidates: Vec<CastCandidate>,
) -> AppResult<Vec<CastMember>> {
    run_blocking(app, move |service, session| {
        scripting(service, session)?.cast_import(project_id, candidates)
    })
    .await
}

#[allow(dead_code)]
pub fn emit_scripting_changed<R: Runtime>(app: &AppHandle<R>, project_id: i64) {
    let _ = app.emit(SCRIPTING_CHANGED_EVENT, ScriptingChanged { project_id });
}

command_set!(
    preproduction_scripting_get,
    preproduction_scripting_create,
    preproduction_scripting_save,
    preproduction_scripting_unit_save,
    preproduction_scripting_cast_add,
    preproduction_scripting_cast_rename,
    preproduction_scripting_cast_remove,
    preproduction_scripting_cast_import,
);
