use crate::commands::project::run_blocking;
use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::models::Script;
use crate::features::preproduction::scripting::models::ScriptUnit;
use crate::features::preproduction::scripting::service::ScriptingWorkspace;
use crate::features::project::service::ProjectService;
use crate::features::workspace::session::WorkspaceSession;
use crate::models::error::AppResult;
use tauri::AppHandle;
use tauri::Runtime;

fn scripting(
    service: &ProjectService,
    session: &WorkspaceSession,
) -> AppResult<ScriptingWorkspace> {
    Ok(ScriptingWorkspace::new(service.open(session)?))
}

pub fn get_script(
    service: &ProjectService,
    session: &WorkspaceSession,
    project_id: i64,
) -> AppResult<Option<Script>> {
    scripting(service, session)?.get(project_id)
}

pub fn save_script(
    service: &ProjectService,
    session: &WorkspaceSession,
    project_id: i64,
    script: Script,
) -> AppResult<()> {
    scripting(service, session)?.save(project_id, script)
}

pub fn save_unit(
    service: &ProjectService,
    session: &WorkspaceSession,
    project_id: i64,
    unit: ScriptUnit,
    seq: i64,
) -> AppResult<()> {
    scripting(service, session)?.unit_save(project_id, unit, seq)
}

pub fn save_cast(
    service: &ProjectService,
    session: &WorkspaceSession,
    project_id: i64,
    extra_cast: Vec<CastMember>,
) -> AppResult<()> {
    scripting(service, session)?.cast_save(project_id, extra_cast)
}

#[tauri::command]
pub async fn scripting_get<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
) -> AppResult<Option<Script>> {
    run_blocking(app, move |service, session| {
        get_script(service, session, project_id)
    })
    .await
}

#[tauri::command]
pub async fn scripting_save<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    script: Script,
) -> AppResult<()> {
    run_blocking(app, move |service, session| {
        save_script(service, session, project_id, script)
    })
    .await
}

#[tauri::command]
pub async fn scripting_unit_save<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    unit: ScriptUnit,
    seq: i64,
) -> AppResult<()> {
    run_blocking(app, move |service, session| {
        save_unit(service, session, project_id, unit, seq)
    })
    .await
}

#[tauri::command]
pub async fn scripting_cast_save<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    extra_cast: Vec<CastMember>,
) -> AppResult<()> {
    run_blocking(app, move |service, session| {
        save_cast(service, session, project_id, extra_cast)
    })
    .await
}

command_set!(
    scripting_get,
    scripting_save,
    scripting_unit_save,
    scripting_cast_save,
);
