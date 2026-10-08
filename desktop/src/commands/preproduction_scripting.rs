use crate::commands::_changed::emit_project_changed;
use crate::commands::project::run_blocking;
use crate::container::AppContainer;
use crate::features::novel::knowledge::service::KnowledgeService;
use crate::features::novel::service::NovelService;
use crate::features::novel::translation::service::TranslationService;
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
use crate::mcp::provider::SourceServices;
use crate::mcp::provider::build_sources;
use crate::mcp::sources::Sources;
use crate::models::error::AppResult;
use tauri::AppHandle;
use tauri::Manager;
use tauri::Runtime;

const SCRIPTING_CHANGED_EVENT: &str = "scripting-changed";

pub struct AppScriptHost<R: Runtime>(pub AppHandle<R>);

impl<R: Runtime> ScriptHost for AppScriptHost<R> {
    fn projects(&self) -> AppResult<ProjectWorkspace> {
        let session = self.0.state::<WorkspaceSession>();
        Ok(self.0.state::<ProjectService>().open(&session)?)
    }

    fn sources(&self) -> Result<Sources, String> {
        let novels = self.0.state::<NovelService>();
        let knowledge = self.0.state::<KnowledgeService>();
        let translation = self.0.state::<TranslationService>();
        let projects = self.0.state::<ProjectService>();
        let services = SourceServices {
            novels: &novels,
            knowledge: &knowledge,
            translation: &translation,
            projects: &projects,
        };
        build_sources(&services, &self.0.state::<WorkspaceSession>())
    }

    fn settings(&self) -> SettingsRepository {
        self.0.state::<AppContainer>().settings_repository()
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

pub fn emit_scripting_changed<R: Runtime>(app: &AppHandle<R>, project_id: i64) {
    emit_project_changed(app, SCRIPTING_CHANGED_EVENT, project_id);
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
