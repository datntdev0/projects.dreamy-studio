use std::fs;
use std::path::Path;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use tauri::AppHandle;
use tauri::Manager;
use tauri::test::MockRuntime;

use crate::features::novel::service::NovelService;
use crate::features::novel::translation::service::TranslationService;
use crate::features::workspace::load::LoadEvent;
use crate::features::workspace::load::LoadRequest;
use crate::features::workspace::loader::WorkspaceLoader;
use crate::features::workspace::repository::WorkspaceRepository;
use crate::features::workspace::service::WorkspaceService;
use crate::features::workspace::session::WorkspaceSession;
use crate::infra::logging::Logger;
use crate::infra::storage::database::Database;
use crate::infra::storage::migrator::Migrator;
use crate::infra::storage::migrator::app_scripts;

const WORKSPACE_FOLDER: &str = "workspace";

pub fn enter_workspace(app: &AppHandle<MockRuntime>, root: &Path, database: &Path) -> PathBuf {
    manage_novel_services(app);
    prepare_application_database(database);
    let service = WorkspaceService::new(WorkspaceRepository::new(database.to_path_buf()));
    let loader = WorkspaceLoader::new(Logger::new(root.join("logs")), service);
    let session = app.state::<WorkspaceSession>();
    let folder = root.join(WORKSPACE_FOLDER);
    fs::create_dir_all(&folder).unwrap();
    let request = LoadRequest::new(folder.to_string_lossy(), None);
    loader
        .load(&session, request, &|_event: LoadEvent| {})
        .unwrap();
    loader.enter(&session).unwrap();
    folder
}

pub fn manage_novel_services(app: &AppHandle<MockRuntime>) {
    if app.try_state::<WorkspaceSession>().is_some() {
        return;
    }
    app.manage(WorkspaceSession::new());
    app.manage(NovelService::new());
    app.manage(TranslationService::new());
}

fn prepare_application_database(database: &Path) {
    let mut created = Database::create(database).unwrap();
    let scripts = app_scripts().unwrap();
    Migrator::migrate(created.connection_mut(), &scripts, &AtomicBool::new(false)).unwrap();
}
