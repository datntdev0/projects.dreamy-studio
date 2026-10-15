use std::fs;
use std::path::Path;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use tauri::AppHandle;
use tauri::Manager;
use tauri::test::MockRuntime;

use crate::features::backend::service::Synthesizer;
use crate::features::library::service::LibraryService;
use crate::features::novel::knowledge::service::KnowledgeService;
use crate::features::novel::service::NovelService;
use crate::features::novel::translation::service::TranslationService;
use crate::features::pipeline::analyzer::Analyzer;
use crate::features::pipeline::executor::PipelineExecutor;
use crate::features::pipeline::job::JobRegistry;
use crate::features::pipeline::jobs::analysis::AnalysisJobFactory;
use crate::features::pipeline::jobs::audio::AudioJobFactory;
use crate::features::pipeline::jobs::translation::TranslationJobFactory;
use crate::features::pipeline::translator::Translator;
use crate::features::project::service::ProjectService;
use crate::features::settings::repository::SettingsRepository;
use crate::features::settings::service::SettingsService;
use crate::features::workspace::load::LoadEvent;
use crate::features::workspace::load::LoadRequest;
use crate::features::workspace::loader::WorkspaceLoader;
use crate::features::workspace::repository::WorkspaceRepository;
use crate::features::workspace::service::WorkspaceService;
use crate::features::workspace::sessions::WorkspaceSessions;
use crate::infra::logging::Logger;
use crate::infra::secret_store::SecretStore;
use crate::infra::storage::database::Database;
use crate::infra::storage::migrator::Migrator;
use crate::infra::storage::migrator::app_scripts;
use crate::testing::host::CALLER_LABEL;

const SETTINGS_FILE: &str = "settings.json";
const WORKSPACE_FOLDER: &str = "workspace";

pub fn enter_workspace(app: &AppHandle<MockRuntime>, root: &Path, database: &Path) -> PathBuf {
    manage_novel_services(app);
    prepare_application_database(database);
    let service = WorkspaceService::new(WorkspaceRepository::new(database.to_path_buf()));
    let loader = WorkspaceLoader::new(Logger::new(root.join("logs")), service);
    let session = app.state::<WorkspaceSessions>().of(CALLER_LABEL);
    let folder = root.join(WORKSPACE_FOLDER);
    fs::create_dir_all(&folder).unwrap();
    let request = LoadRequest::new(folder.to_string_lossy(), None);
    loader
        .load(&session, request, &|_event: LoadEvent| {})
        .unwrap();
    loader.enter(&session).unwrap();
    folder
}

pub fn manage_audio_pipeline(
    app: &AppHandle<MockRuntime>,
    root: &Path,
    synthesizer: Arc<dyn Synthesizer>,
) {
    manage_novel_services(app);
    let projects = app.state::<ProjectService>().inner().clone();
    let library = app.state::<LibraryService>().inner().clone();
    let settings = SettingsRepository::new(root.join(SETTINGS_FILE), SecretStore::default());
    app.manage(PipelineExecutor::new());
    app.manage(JobRegistry::new().register(Arc::new(AudioJobFactory::new(
        projects,
        library,
        synthesizer,
    ))));
    app.manage(SettingsService::new(settings));
}

pub fn manage_novel_services(app: &AppHandle<MockRuntime>) {
    if app.try_state::<WorkspaceSessions>().is_some() {
        return;
    }
    app.manage(WorkspaceSessions::new());
    app.manage(LibraryService::new());
    app.manage(NovelService::new());
    app.manage(ProjectService::new());
    app.manage(KnowledgeService::new());
    app.manage(TranslationService::new());
}

pub fn manage_pipeline(
    app: &AppHandle<MockRuntime>,
    root: &Path,
    translator: Arc<dyn Translator>,
    analyzer: Arc<dyn Analyzer>,
) {
    manage_novel_services(app);
    let translation = app.state::<TranslationService>().inner().clone();
    let knowledge = app.state::<KnowledgeService>().inner().clone();
    let settings = SettingsRepository::new(root.join(SETTINGS_FILE), SecretStore::default());
    app.manage(PipelineExecutor::new());
    app.manage(
        JobRegistry::new()
            .register(Arc::new(TranslationJobFactory::new(
                translation,
                translator,
            )))
            .register(Arc::new(AnalysisJobFactory::new(knowledge, analyzer))),
    );
    app.manage(SettingsService::new(settings));
}

fn prepare_application_database(database: &Path) {
    let mut created = Database::create(database).unwrap();
    let scripts = app_scripts().unwrap();
    Migrator::migrate(created.connection_mut(), &scripts, &AtomicBool::new(false)).unwrap();
}
