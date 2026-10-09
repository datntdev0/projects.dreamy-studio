use tauri::App;
use tauri::AppHandle;
use tauri::Builder;
use tauri::Manager;
use tauri::RunEvent;
use tauri::Runtime;
use tauri::http::Request;
use tauri::http::Response;

use std::sync::Arc;
use std::sync::Mutex;

use crate::commands;
use crate::commands::preproduction_lookbook::AppLookbookHost;
use crate::commands::preproduction_scripting::AppScriptHost;
use crate::commands::production_audiobook::AppSynthesizer;
use crate::commands::production_storybook::AppStorybookHost;
use crate::commands::workflow::AppWorkflowHost;
use crate::container::AppContainer;
use crate::features::assistant::service::AssistantService;
use crate::features::assistant::service::CliAssistantAgent;
use crate::features::assistant::service::McpEndpoint;
use crate::features::backend::cache::SpeechCache;
use crate::features::backend::cloud::CloudAccountService;
use crate::features::backend::remote::RemoteBackendService;
use crate::features::backend::service::BackendService;
use crate::features::browser::service::BrowserDeps;
use crate::features::browser::service::BrowserSessionService;
use crate::features::library::service::LibraryService;
use crate::features::novel::knowledge::service::KnowledgeService;
use crate::features::novel::service::NovelService;
use crate::features::pipeline::agent::AgentTranslator;
use crate::features::pipeline::analyzer::AgentAnalyzer;
use crate::features::pipeline::codex_image::CodexImageGenerator;
use crate::features::pipeline::executor::PipelineExecutor;
use crate::features::pipeline::job::JobRegistry;
use crate::features::pipeline::jobs::analysis::AnalysisJobFactory;
use crate::features::pipeline::jobs::audio::AudioJobFactory;
use crate::features::pipeline::jobs::canvas::CanvasJobFactory;
use crate::features::pipeline::jobs::encoder::EncoderJobFactory;
use crate::features::pipeline::jobs::lookbook::description::DescriptionJobFactory;
use crate::features::pipeline::jobs::lookbook::visual::VisualJobFactory;
use crate::features::pipeline::jobs::script::ScriptJobFactory;
use crate::features::pipeline::jobs::storybook::beats::BeatsJobFactory;
use crate::features::pipeline::jobs::storybook::frames::FramesJobFactory;
use crate::features::pipeline::jobs::translation::TranslationJobFactory;
use crate::features::postproduction::videoeditor::urls::ENCODER_SCHEME;
use crate::features::preproduction::lookbook::render::LookbookGenerator;
use crate::features::production::storybook::render::StorybookGenerator;
use crate::features::project::service::ProjectService;
use crate::features::settings::install::CliInstaller;
use crate::features::settings::models::Theme;
use crate::features::settings::service::SettingsService;
use crate::features::workflow::service::WorkflowService;
use crate::features::workflow::steps::catalog;
use crate::features::workspace::loader::WorkspaceLoader;
use crate::features::workspace::repository::WorkspaceRepository;
use crate::features::workspace::service::WorkspaceService;
use crate::features::workspace::session::WorkspaceSession;
use crate::infra::startup::launch::StartupService;
use crate::infra::startup::manifest::manifest;
use crate::infra::startup::setup::SetupDeps;
use crate::infra::startup::setup::SetupService;
use crate::infra::window_state;
use crate::mcp::grants::McpGrants;
use crate::mcp::provider::AppSourceProvider;
use crate::mcp::server::McpServer;
use crate::models::media::stream::StreamKind;
use crate::protocols;

pub fn run() {
    let app = configure(tauri::Builder::default())
        .setup(setup)
        .build(tauri::generate_context!())
        .expect("error while building tauri application");
    app.run(handle_run_event);
}

pub fn configure<R: Runtime>(builder: Builder<R>) -> Builder<R> {
    let builder = builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init());
    let builder = register_stream(builder, "dreamy-sound", StreamKind::Sound);
    let builder = register_stream(builder, "dreamy-video", StreamKind::Video);
    let builder = register_media(builder, commands::production_canvas::CANVAS_MEDIA_SCHEME);
    let builder = register_media(
        builder,
        commands::production_storybook::STORYBOOK_MEDIA_SCHEME,
    );
    let builder = register_media(
        builder,
        commands::preproduction_lookbook::LOOKBOOK_MEDIA_SCHEME,
    );
    let builder = register_encoder(builder);
    builder.invoke_handler(commands::router(vec![
        commands::app::commands(),
        commands::setup::commands(),
        commands::settings::commands(),
        commands::backend::commands(),
        commands::browser::commands(),
        commands::workspace::commands(),
        commands::novel::commands(),
        commands::novel_translation::commands(),
        commands::novel_knowledge::commands(),
        commands::assistant::commands(),
        commands::pipeline::commands(),
        commands::project::commands(),
        commands::preproduction_lookbook::commands(),
        commands::preproduction_scripting::commands(),
        commands::production_audiobook::commands(),
        commands::production_canvas::commands(),
        commands::production_storybook::commands(),
        commands::postproduction_encoder::commands(),
        commands::library::commands(),
        commands::workflow::commands(),
    ]))
}

fn register_stream<R: Runtime>(builder: Builder<R>, scheme: &str, kind: StreamKind) -> Builder<R> {
    builder.register_asynchronous_uri_scheme_protocol(scheme, move |context, request, responder| {
        let app = context.app_handle().clone();
        tauri::async_runtime::spawn_blocking(move || {
            serve_stream(&app, request, kind, |response| responder.respond(response));
        });
    })
}

fn register_encoder<R: Runtime>(builder: Builder<R>) -> Builder<R> {
    builder.register_asynchronous_uri_scheme_protocol(
        ENCODER_SCHEME,
        |context, request, responder| {
            let app = context.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || {
                responder.respond(protocols::encoder::respond_encoder(&app, request));
            });
        },
    )
}

fn register_media<R: Runtime>(builder: Builder<R>, scheme: &str) -> Builder<R> {
    builder.register_asynchronous_uri_scheme_protocol(scheme, |context, request, responder| {
        let app = context.app_handle().clone();
        tauri::async_runtime::spawn_blocking(move || {
            responder.respond(protocols::media::respond_media(&app, request));
        });
    })
}

pub fn serve_stream<R: Runtime>(
    app: &AppHandle<R>,
    request: Request<Vec<u8>>,
    kind: StreamKind,
    send: impl FnOnce(Response<Vec<u8>>),
) {
    send(protocols::stream::respond(app, request, kind));
}

fn handle_run_event<R: Runtime>(app: &AppHandle<R>, event: RunEvent) {
    if let RunEvent::Exit = event {
        if let Some(executor) = app.try_state::<PipelineExecutor>() {
            executor.cancel();
        }
        if let Some(server) = app.try_state::<McpServer>() {
            server.stop();
        }
        if let Some(browser) = app.try_state::<Arc<BrowserSessionService>>() {
            browser.shutdown();
        }
        if let Some(container) = app.try_state::<AppContainer>() {
            container.backend.stop();
            container.logger.info("app", "backend stopped on exit");
        }
    }
}

fn setup<R: Runtime>(app: &mut App<R>) -> Result<(), Box<dyn std::error::Error>> {
    let container = AppContainer::new();
    install(app, container);
    Ok(())
}

pub fn install<R: Runtime>(app: &App<R>, container: AppContainer) {
    log_startup(app, &container);
    let browser = manage_browser(app, &container);
    manage_workspace(app, &container, browser);
    manage_assistant(app, &container);
    manage_workflow(app);
    manage_backend(app, &container);
    manage_setup(app, &container);
    app.manage(container);
    prepare_window(app);
}

fn prepare_window<R: Runtime>(app: &App<R>) {
    let Some(window) = app.get_webview_window(commands::workspace::MAIN_WINDOW_LABEL) else {
        return;
    };
    let service = app.state::<SettingsService>();
    let theme = service.general().theme.unwrap_or(Theme::Dark);
    window_state::apply_background(&window, theme);
    window_state::prepare(&window, app.handle(), service.window());
}

fn manage_workspace<R: Runtime>(
    app: &App<R>,
    container: &AppContainer,
    browser: Arc<BrowserSessionService>,
) {
    let repository = WorkspaceRepository::new(container.database_path.clone());
    let service = WorkspaceService::new(repository);
    let loader = WorkspaceLoader::from_container(container, service.clone());
    app.manage(
        SettingsService::new(container.settings_repository())
            .with_status(container.agent_status.clone())
            .with_portable(container.config.portable),
    );
    app.manage(WorkspaceSession::new());
    app.manage(service);
    app.manage(loader);
    app.manage(NovelService::new());
    let projects = ProjectService::new();
    let library = LibraryService::new();
    manage_pipeline(app, container, &projects, &library, browser);
    app.manage(projects);
    app.manage(library);
}

fn manage_backend<R: Runtime>(app: &App<R>, container: &AppContainer) {
    let remote = Arc::new(RemoteBackendService::new(container.settings_repository()));
    let cloud = Arc::new(CloudAccountService::new(
        container.settings_repository(),
        SpeechCache::new(&container.config.caches_dir),
    ));
    app.manage(remote.clone());
    app.manage(cloud.clone());
    app.manage(BackendService::new(
        container.supervisor.clone(),
        remote,
        cloud,
        container.config.backend_data_dir.clone(),
        container.config.backend_logs_dir(),
    ));
}

fn manage_setup<R: Runtime>(app: &App<R>, container: &AppContainer) {
    app.manage(SetupService::new(SetupDeps {
        config: container.config.clone(),
        manifest: manifest().startup(),
        agent: container.agent.clone(),
        runtime_libraries: Some(AppContainer::runtime_libraries_dir()),
        logger: container.logger.clone(),
    }));
    app.manage(cli_installer(container));
    app.manage(StartupService::new(
        container.directories.root.clone(),
        container.database_path.clone(),
        container.logger.clone(),
        container.backend.clone(),
    ));
}

fn manage_browser<R: Runtime>(
    app: &App<R>,
    container: &AppContainer,
) -> Arc<BrowserSessionService> {
    let browser = BrowserSessionService::start(BrowserDeps {
        config: container.config.clone(),
        settings: container.settings_repository(),
        installer: cli_installer(container),
        logger: container.logger.clone(),
    });
    app.manage(browser.clone());
    browser
}

fn cli_installer(container: &AppContainer) -> CliInstaller {
    CliInstaller::new(
        container.config.clone(),
        manifest().clone(),
        container.logger.clone(),
    )
}

fn manage_assistant<R: Runtime>(app: &App<R>, container: &AppContainer) {
    let grants = McpGrants::new();
    let endpoint: McpEndpoint = Arc::new(Mutex::new(None));
    let agent = Arc::new(CliAssistantAgent::new(
        container.settings_repository(),
        Some(container.directories.logs.clone()),
        endpoint.clone(),
    ));
    app.manage(AssistantService::new(agent, grants.clone()));
    let host = Arc::new(AppSourceProvider(app.handle().clone()));
    match McpServer::start(grants.clone(), host) {
        Ok(server) => {
            *endpoint.lock().unwrap_or_else(|error| error.into_inner()) = Some(server.endpoint());
            app.manage(server);
        }
        Err(error) => {
            let message = format!("assistant server did not start: {error}");
            container.logger.log("WARN", "assistant", &message);
        }
    }
    app.manage(grants);
}

fn manage_pipeline<R: Runtime>(
    app: &App<R>,
    container: &AppContainer,
    projects: &ProjectService,
    library: &LibraryService,
    browser: Arc<BrowserSessionService>,
) {
    let translation = crate::features::novel::translation::service::TranslationService::new();
    let translator = std::sync::Arc::new(AgentTranslator::new(container.settings_repository()));
    let knowledge = KnowledgeService::new();
    let analyzer = std::sync::Arc::new(AgentAnalyzer::new(container.settings_repository()));
    app.manage(translation.clone());
    app.manage(knowledge.clone());
    app.manage(PipelineExecutor::with_logs(
        container.directories.logs.clone(),
    ));
    app.manage(
        JobRegistry::new()
            .register(std::sync::Arc::new(TranslationJobFactory::new(
                translation,
                translator,
            )))
            .register(std::sync::Arc::new(AnalysisJobFactory::new(
                knowledge, analyzer,
            )))
            .register(std::sync::Arc::new(AudioJobFactory::new(
                projects.clone(),
                library.clone(),
                std::sync::Arc::new(AppSynthesizer::new(app.handle().clone())),
            )))
            .register(Arc::new(EncoderJobFactory::new(projects.clone())))
            .register(Arc::new(ScriptJobFactory::new(Arc::new(AppScriptHost(
                app.handle().clone(),
            )))))
            .register(Arc::new(DescriptionJobFactory::new(Arc::new(
                AppLookbookHost(app.handle().clone()),
            ))))
            .register(Arc::new(VisualJobFactory::new(Arc::new(AppLookbookHost(
                app.handle().clone(),
            )))))
            .register(Arc::new(BeatsJobFactory::new(Arc::new(AppStorybookHost(
                app.handle().clone(),
            )))))
            .register(Arc::new(FramesJobFactory::new(Arc::new(AppStorybookHost(
                app.handle().clone(),
            )))))
            .register(Arc::new(CanvasJobFactory::new(
                projects.clone(),
                library.clone(),
                browser.clone(),
                CodexImageGenerator::new(container.settings_repository()),
            ))),
    );
    app.manage(StorybookGenerator::new(
        projects.clone(),
        browser.clone(),
        CodexImageGenerator::new(container.settings_repository()),
    ));
    app.manage(LookbookGenerator::new(
        projects.clone(),
        browser,
        CodexImageGenerator::new(container.settings_repository()),
    ));
}

fn manage_workflow<R: Runtime>(app: &App<R>) {
    let host = Arc::new(AppWorkflowHost(app.handle().clone()));
    app.manage(WorkflowService::new(host, catalog()));
}

fn log_startup<R: Runtime>(app: &App<R>, container: &AppContainer) {
    let logger = &container.logger;
    if let Err(error) = logger.prepare() {
        eprintln!("cannot prepare log directory: {error}");
        return;
    }
    let package = app.package_info();
    let lines = [
        format!("{} {} started", package.name, package.version),
        format!("root directory: {}", container.config.root_dir.display()),
        format!("data directory: {}", container.directories.root.display()),
        format!("log directory: {}", container.directories.logs.display()),
        format!(
            "application database: {}",
            container.database_path.display()
        ),
        format!("settings file: {}", container.settings_path.display()),
        format!(
            "runtime directory: {}",
            container.config.runtime_dir.display()
        ),
        format!(
            "toolbox directory: {}",
            container.config.toolbox_dir.display()
        ),
        format!(
            "backend data directory: {}",
            container.config.backend_data_dir.display()
        ),
        match &container.config.source {
            Some(source) => format!(
                "configuration: {} (portable: {})",
                source.display(),
                container.config.portable
            ),
            None => "configuration: defaults".to_string(),
        },
    ];
    for line in &lines {
        logger.info("app", line);
    }
}
