use crate::commands::_changed::emit_project_changed;
use crate::commands::_scope::WorkspaceScope;
use crate::commands::_sources::app_projects;
use crate::commands::_sources::app_settings;
use crate::commands::_sources::app_sources;
use crate::commands::project::run_blocking;
use crate::features::pipeline::jobs::script::ScriptHost;
use crate::features::preproduction::scripting::models::CastCandidate;
use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::models::Script;
use crate::features::preproduction::scripting::models::ScriptUnit;
use crate::features::preproduction::scripting::service::ScriptingWorkspace;
use crate::features::project::service::ProjectService;
use crate::features::project::service::ProjectWorkspace;
use crate::features::settings::repository::SettingsRepository;
use crate::features::workspace::session::WorkspaceSession;
use crate::mcp::sources::Sources;
use crate::models::error::AppResult;
use tauri::Runtime;

const SCRIPTING_CHANGED_EVENT: &str = "scripting-changed";

pub struct AppScriptHost<R: Runtime>(pub WorkspaceScope<R>);

impl<R: Runtime> ScriptHost for AppScriptHost<R> {
    fn projects(&self) -> AppResult<ProjectWorkspace> {
        app_projects(&self.0)
    }

    fn sources(&self) -> Result<Sources, String> {
        app_sources(&self.0)
    }

    fn settings(&self) -> SettingsRepository {
        app_settings(&self.0)
    }

    fn scripting_changed(&self, project_id: i64) {
        emit_scripting_changed(&self.0, project_id);
    }
}

fn scripting(
    service: &ProjectService,
    session: &WorkspaceSession,
) -> AppResult<ScriptingWorkspace> {
    Ok(ScriptingWorkspace::new(service.open(session)?))
}

#[tauri::command]
pub async fn preproduction_scripting_get<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
) -> AppResult<Option<Script>> {
    run_blocking(app, move |service, session| {
        scripting(service, session)?.get(project_id)
    })
    .await
}

#[tauri::command]
pub async fn preproduction_scripting_delete<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
) -> AppResult<()> {
    run_blocking(app, move |service, session| {
        scripting(service, session)?.delete(project_id)
    })
    .await
}

#[tauri::command]
pub async fn preproduction_scripting_create<R: Runtime>(
    app: WorkspaceScope<R>,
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
    app: WorkspaceScope<R>,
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
    app: WorkspaceScope<R>,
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
    app: WorkspaceScope<R>,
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
    app: WorkspaceScope<R>,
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
    app: WorkspaceScope<R>,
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
    app: WorkspaceScope<R>,
    project_id: i64,
    candidates: Vec<CastCandidate>,
) -> AppResult<Vec<CastMember>> {
    run_blocking(app, move |service, session| {
        scripting(service, session)?.cast_import(project_id, candidates)
    })
    .await
}

pub fn emit_scripting_changed<R: Runtime>(app: &WorkspaceScope<R>, project_id: i64) {
    emit_project_changed(app, SCRIPTING_CHANGED_EVENT, project_id);
}

command_set!(
    preproduction_scripting_get,
    preproduction_scripting_delete,
    preproduction_scripting_create,
    preproduction_scripting_save,
    preproduction_scripting_unit_save,
    preproduction_scripting_cast_add,
    preproduction_scripting_cast_rename,
    preproduction_scripting_cast_remove,
    preproduction_scripting_cast_import,
);

#[cfg(test)]
#[path = "../../test/commands/preproduction_scripting.test.rs"]
mod tests;
