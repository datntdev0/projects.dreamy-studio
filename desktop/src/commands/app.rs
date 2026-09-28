use crate::features::settings::models::Theme;
use crate::features::settings::service::SettingsService;
use crate::infra::window_state;
use serde::Serialize;
use std::sync::atomic::AtomicU32;
use std::sync::atomic::Ordering;
use tauri::AppHandle;
use tauri::Manager;
use tauri::Runtime;
use tauri::WebviewUrl;
use tauri::WebviewWindowBuilder;

const WINDOW_TITLE: &str = "Dreamy Studio";
const SECONDARY_WINDOW_PREFIX: &str = "window-";
static NEXT_WINDOW_INDEX: AtomicU32 = AtomicU32::new(1);

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: String,
    pub version: String,
}

impl AppInfo {
    pub fn new(name: impl Into<String>, version: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            version: version.into(),
        }
    }
}

fn next_window_label() -> String {
    let index = NEXT_WINDOW_INDEX.fetch_add(1, Ordering::Relaxed);
    format!("{SECONDARY_WINDOW_PREFIX}{index}")
}

fn open_window<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    let theme = app
        .state::<SettingsService>()
        .general()
        .theme
        .unwrap_or(Theme::Dark);
    let window = WebviewWindowBuilder::new(app, next_window_label(), WebviewUrl::default())
        .title(WINDOW_TITLE)
        .inner_size(1280.0, 800.0)
        .min_inner_size(960.0, 540.0)
        .build()
        .map_err(|error| error.to_string())?;
    window_state::apply_background(&window, theme);
    Ok(())
}

#[tauri::command]
pub fn app_info<R: Runtime>(app: AppHandle<R>) -> AppInfo {
    AppInfo::new(
        app.package_info().name.clone(),
        app.package_info().version.to_string(),
    )
}

#[tauri::command]
pub fn app_quit<R: Runtime>(app: AppHandle<R>) {
    app.exit(0);
}

#[tauri::command]
pub async fn app_window_new<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    open_window(&app)
}

command_set!(app_info, app_quit, app_window_new);
