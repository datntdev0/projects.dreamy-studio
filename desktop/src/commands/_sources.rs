use crate::container::AppContainer;
use crate::features::novel::knowledge::service::KnowledgeService;
use crate::features::novel::service::NovelService;
use crate::features::novel::translation::service::TranslationService;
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

pub fn app_projects<R: Runtime>(app: &AppHandle<R>) -> AppResult<ProjectWorkspace> {
    let session = app.state::<WorkspaceSession>();
    Ok(app.state::<ProjectService>().open(&session)?)
}

pub fn app_sources<R: Runtime>(app: &AppHandle<R>) -> Result<Sources, String> {
    let novels = app.state::<NovelService>();
    let knowledge = app.state::<KnowledgeService>();
    let translation = app.state::<TranslationService>();
    let projects = app.state::<ProjectService>();
    let services = SourceServices {
        novels: &novels,
        knowledge: &knowledge,
        translation: &translation,
        projects: &projects,
    };
    build_sources(&services, &app.state::<WorkspaceSession>())
}

pub fn app_settings<R: Runtime>(app: &AppHandle<R>) -> SettingsRepository {
    app.state::<AppContainer>().settings_repository()
}
