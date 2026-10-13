use serde::Serialize;
use serde_json::Value;
use std::path::Path;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::AtomicUsize;
use std::sync::atomic::Ordering;
use tauri::App;
use tauri::AppHandle;
use tauri::Manager;
use tauri::WebviewUrl;
use tauri::WebviewWindow;
use tauri::WebviewWindowBuilder;
use tauri::async_runtime::block_on;
use tauri::ipc::CallbackFn;
use tauri::ipc::Channel;
use tauri::ipc::InvokeBody;
use tauri::test::INVOKE_KEY;
use tauri::test::MockRuntime;
use tauri::test::get_ipc_response;
use tauri::test::mock_builder;
use tauri::test::mock_context;
use tauri::test::noop_assets;
use tauri::webview::InvokeRequest;

use crate::bootstrap::configure;
use crate::commands::novel::novel_package_inspect;
use crate::commands::setup::setup_pause;
use crate::commands::setup::setup_run;
use crate::commands::setup::startup_run;
use crate::features::settings::check::NoAgentCheck;
use crate::infra::backend::BackendError;
use crate::infra::backend::BackendHost;
use crate::infra::backend::BackendReady;
use crate::infra::logging::Logger;
use crate::infra::startup::launch::StartupService;
use crate::infra::startup::manifest::ManifestItem;
use crate::infra::startup::manifest::SetupManifest;
use crate::infra::startup::setup::SetupDeps;
use crate::infra::startup::setup::SetupService;
use crate::testing::files::TempDir;
use crate::testing::files::config_in;
use crate::testing::workspace::enter_workspace;
use crate::testing::workspace::manage_novel_services;

const CALLER_LABEL: &str = "caller";
const DATABASE_FILE: &str = "application.dreamydb";

pub type EventHook = Arc<dyn Fn(&AppHandle<MockRuntime>, &Value) + Send + Sync>;

pub struct CommandRun {
    pub events: Vec<Value>,
    pub result: Result<Value, Value>,
}

pub struct StubBackend {
    failure: Mutex<Option<BackendError>>,
    starts: AtomicUsize,
}

impl StubBackend {
    pub fn new() -> Self {
        Self {
            failure: Mutex::new(None),
            starts: AtomicUsize::new(0),
        }
    }

    pub fn fail_next(&self, error: BackendError) {
        *self.failure.lock().unwrap() = Some(error);
    }

    pub fn starts(&self) -> usize {
        self.starts.load(Ordering::SeqCst)
    }
}

impl BackendHost for StubBackend {
    fn start(&self, _cancel: &AtomicBool) -> Result<BackendReady, BackendError> {
        self.starts.fetch_add(1, Ordering::SeqCst);
        match self.failure.lock().unwrap().take() {
            Some(error) => Err(error),
            None => Ok(BackendReady {
                port: 1,
                spawned: true,
            }),
        }
    }

    fn stop(&self) {}
}

pub struct CommandHost {
    app: App<MockRuntime>,
    caller: WebviewWindow<MockRuntime>,
    pub backend: Arc<StubBackend>,
    directory: TempDir,
}

impl CommandHost {
    pub fn new(items: Vec<ManifestItem>) -> Self {
        let directory = TempDir::new();
        let backend = Arc::new(StubBackend::new());
        let app = configure(mock_builder())
            .build(mock_context(noop_assets()))
            .unwrap();
        let caller = WebviewWindowBuilder::new(&app, CALLER_LABEL, WebviewUrl::default())
            .build()
            .unwrap();
        let logger = Logger::new(directory.path().join("logs"));
        app.manage(SetupService::new(SetupDeps {
            config: config_in(directory.path()),
            manifest: SetupManifest { items },
            agent: Arc::new(NoAgentCheck),
            runtime_libraries: None,
            logger: logger.clone(),
        }));
        app.manage(StartupService::new(
            directory.path().to_path_buf(),
            directory.path().join(DATABASE_FILE),
            logger,
            backend.clone(),
        ));
        Self {
            app,
            caller,
            backend,
            directory,
        }
    }

    pub fn database(&self) -> PathBuf {
        self.directory.path().join(DATABASE_FILE)
    }

    pub fn enter_workspace(&self) -> PathBuf {
        enter_workspace(self.app.handle(), self.directory.path(), &self.database())
    }

    pub fn handle(&self) -> AppHandle<MockRuntime> {
        self.app.handle().clone()
    }

    pub fn inspect_package(&self, path: &Path) -> CommandRun {
        let app = self.handle();
        let events = Arc::new(Mutex::new(Vec::new()));
        let channel = recording_channel(&app, &events, Arc::new(|_, _| {}));
        let path = path.to_string_lossy().into_owned();
        let result = block_on(novel_package_inspect(path, channel));
        finish(events, result)
    }

    pub fn invoke(&self, command: &str, payload: Value) -> Result<Value, Value> {
        let request = InvokeRequest {
            cmd: command.into(),
            callback: CallbackFn(0),
            error: CallbackFn(1),
            url: "http://tauri.localhost".parse().unwrap(),
            body: InvokeBody::Json(payload),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.to_string(),
        };
        get_ipc_response(&self.caller, request).map(|body| body.deserialize::<Value>().unwrap())
    }

    pub fn manage_novel_services(&self) {
        manage_novel_services(self.app.handle());
    }

    pub fn root(&self) -> &Path {
        self.directory.path()
    }

    pub fn run_setup(&self) -> CommandRun {
        self.run_setup_with(|_, _| {})
    }

    pub fn run_setup_with(
        &self,
        hook: impl Fn(&AppHandle<MockRuntime>, &Value) + Send + Sync + 'static,
    ) -> CommandRun {
        run_setup_on(self.handle(), Arc::new(hook))
    }

    pub fn run_startup(&self) -> CommandRun {
        let app = self.handle();
        let events = Arc::new(Mutex::new(Vec::new()));
        let channel = recording_channel(&app, &events, Arc::new(|_, _| {}));
        let result = block_on(startup_run(app, channel));
        finish(events, result)
    }
}

pub fn pause_setup_on(app: AppHandle<MockRuntime>) {
    block_on(setup_pause(app));
}

pub fn run_setup_on(app: AppHandle<MockRuntime>, hook: EventHook) -> CommandRun {
    let events = Arc::new(Mutex::new(Vec::new()));
    let channel = recording_channel(&app, &events, hook);
    let result = block_on(setup_run(app, channel));
    finish(events, result)
}

fn finish<T: Serialize, E: Serialize>(
    events: Arc<Mutex<Vec<Value>>>,
    result: Result<T, E>,
) -> CommandRun {
    CommandRun {
        events: events.lock().unwrap().clone(),
        result: result
            .map(|value| serde_json::to_value(value).unwrap())
            .map_err(|error| serde_json::to_value(error).unwrap()),
    }
}

fn recording_channel<T>(
    app: &AppHandle<MockRuntime>,
    events: &Arc<Mutex<Vec<Value>>>,
    hook: EventHook,
) -> Channel<T> {
    let app = app.clone();
    let events = Arc::clone(events);
    Channel::new(move |body| {
        let event: Value = body.deserialize().unwrap();
        hook(&app, &event);
        events.lock().unwrap().push(event);
        Ok(())
    })
}
