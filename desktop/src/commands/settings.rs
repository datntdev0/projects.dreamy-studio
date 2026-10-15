use crate::commands::_scope::WorkspaceScope;
use crate::commands::project::run_blocking;
use crate::commands::workspace::MAIN_WINDOW_LABEL;
use crate::features::project::service::ProjectService;
use crate::features::settings::agent::AgentView;
use crate::features::settings::agent::FeatureSettings;
use crate::features::settings::install::CliInstaller;
use crate::features::settings::install::InstallProgress;
use crate::features::settings::install::InstallView;
use crate::features::settings::models::GeneralSettings;
use crate::features::settings::models::LayoutSettings;
use crate::features::settings::models::SettingsView;
use crate::features::settings::models::Theme;
use crate::features::settings::probe::CliProbe;
use crate::features::settings::prompts::defaults::default_prompts;
use crate::features::settings::prompts::models::PromptBuiltinStyles;
use crate::features::settings::prompts::models::PromptDefault;
use crate::features::settings::prompts::models::PromptTemplatesFile;
use crate::features::settings::prompts::service::PromptWorkspace;
use crate::features::settings::prompts::styles::builtin_styles;
use crate::features::settings::service::SettingsService;
use crate::features::settings::skills::SkillDefault;
use crate::features::settings::skills::SkillVersionsFile;
use crate::features::settings::skills::read_versions;
use crate::features::settings::skills::save_versions;
use crate::features::settings::skills::skill_defaults;
use crate::features::settings::usage::AgentUsage;
use crate::features::workspace::session::WorkspaceSession;
use crate::infra::window_state;
use crate::models::error::AppResult;
use serde::Deserialize;
use std::path::PathBuf;
use tauri::AppHandle;
use tauri::Manager;
use tauri::Runtime;
use tauri::State;
use tauri::async_runtime::spawn_blocking;
use tauri::ipc::Channel;
use tauri_plugin_opener::OpenerExt;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FolderTarget {
    Workspace,
    AppData,
}

pub fn folder_path(
    service: &SettingsService,
    session: &WorkspaceSession,
    target: FolderTarget,
) -> Result<PathBuf, String> {
    match target {
        FolderTarget::AppData => Ok(service.data_dir()),
        FolderTarget::Workspace => match session.current() {
            Some(current) => Ok(PathBuf::from(current.path)),
            None => Err("No workspace is open.".to_string()),
        },
    }
}

#[tauri::command]
pub async fn settings_get<R: Runtime>(app: AppHandle<R>) -> Result<SettingsView, String> {
    spawn_blocking(move || app.state::<SettingsService>().view())
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn settings_general_save<R: Runtime>(
    app: AppHandle<R>,
    general: GeneralSettings,
) -> Result<GeneralSettings, String> {
    spawn_blocking(move || app.state::<SettingsService>().save_general(general))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn settings_layout_save<R: Runtime>(
    app: AppHandle<R>,
    layout: LayoutSettings,
) -> Result<LayoutSettings, String> {
    spawn_blocking(move || app.state::<SettingsService>().save_layout(layout))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn agent_get<R: Runtime>(app: AppHandle<R>) -> Result<AgentView, String> {
    spawn_blocking(move || with_installs(app.state::<SettingsService>().agent_view(), &app.state()))
        .await
        .map_err(|error| error.to_string())
}

pub fn with_installs(mut view: AgentView, installer: &State<'_, CliInstaller>) -> AgentView {
    for provider in &mut view.providers {
        provider.install = installer.view(provider.id);
    }
    view
}

#[tauri::command]
pub async fn agent_feature_save<R: Runtime>(
    app: AppHandle<R>,
    feature: String,
    config: FeatureSettings,
) -> Result<AgentView, String> {
    spawn_blocking(move || {
        app.state::<SettingsService>()
            .save_agent_feature(&feature, config)
            .map(|view| with_installs(view, &app.state()))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn agent_probe<R: Runtime>(app: AppHandle<R>, id: String) -> Result<CliProbe, String> {
    spawn_blocking(move || app.state::<SettingsService>().probe_agent(&id))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn agent_usage<R: Runtime>(
    app: AppHandle<R>,
    id: String,
) -> Result<Option<AgentUsage>, String> {
    spawn_blocking(move || app.state::<SettingsService>().agent_usage(&id))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn agent_login<R: Runtime>(app: AppHandle<R>, id: String) -> Result<(), String> {
    spawn_blocking(move || app.state::<SettingsService>().login_agent(&id))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn agent_logout<R: Runtime>(app: AppHandle<R>, id: String) -> Result<(), String> {
    spawn_blocking(move || app.state::<SettingsService>().logout_agent(&id))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn agent_install<R: Runtime>(
    app: AppHandle<R>,
    id: String,
    channel: Channel<InstallProgress>,
) -> Result<InstallView, String> {
    spawn_blocking(move || {
        app.state::<CliInstaller>().install(&id, &|progress| {
            let _ = channel.send(progress);
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn agent_install_cancel<R: Runtime>(app: AppHandle<R>, id: String) {
    app.state::<CliInstaller>().cancel(&id);
}

#[tauri::command]
pub async fn window_background_set<R: Runtime>(app: AppHandle<R>, theme: Theme) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        window_state::apply_background(&window, theme);
    }
}

#[tauri::command]
pub async fn settings_folder_open<R: Runtime>(
    app: WorkspaceScope<R>,
    target: FolderTarget,
) -> Result<(), String> {
    folder_path(&app.state::<SettingsService>(), app.session(), target).and_then(|path| {
        app.opener()
            .open_path(path.to_string_lossy().into_owned(), None::<&str>)
            .map_err(|error| error.to_string())
    })
}

fn prompts(service: &ProjectService, session: &WorkspaceSession) -> AppResult<PromptWorkspace> {
    Ok(PromptWorkspace::new(service.open(session)?))
}

#[tauri::command]
pub fn prompt_defaults_get() -> Vec<PromptDefault> {
    default_prompts()
}

#[tauri::command]
pub fn prompt_styles_get() -> PromptBuiltinStyles {
    builtin_styles()
}

#[tauri::command]
pub async fn prompt_templates_get<R: Runtime>(
    app: WorkspaceScope<R>,
) -> AppResult<PromptTemplatesFile> {
    run_blocking(app, |service, session| prompts(service, session)?.get()).await
}

#[tauri::command]
pub async fn prompt_templates_save<R: Runtime>(
    app: WorkspaceScope<R>,
    file: PromptTemplatesFile,
) -> AppResult<()> {
    run_blocking(app, move |service, session| {
        prompts(service, session)?.save(file)
    })
    .await
}

#[tauri::command]
pub fn skill_defaults_get() -> Vec<SkillDefault> {
    skill_defaults()
}

#[tauri::command]
pub async fn skill_versions_get<R: Runtime>(
    app: AppHandle<R>,
) -> Result<SkillVersionsFile, String> {
    spawn_blocking(move || read_versions(&app.state::<SettingsService>().data_dir()))
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn skill_versions_save<R: Runtime>(
    app: AppHandle<R>,
    file: SkillVersionsFile,
) -> Result<(), String> {
    spawn_blocking(move || save_versions(&app.state::<SettingsService>().data_dir(), file))
        .await
        .map_err(|error| error.to_string())?
}

command_set!(
    settings_get,
    settings_general_save,
    settings_folder_open,
    settings_layout_save,
    agent_get,
    agent_feature_save,
    agent_probe,
    agent_login,
    agent_install,
    agent_install_cancel,
    agent_usage,
    agent_logout,
    window_background_set,
    prompt_defaults_get,
    prompt_styles_get,
    prompt_templates_get,
    prompt_templates_save,
    skill_defaults_get,
    skill_versions_get,
    skill_versions_save,
);

#[cfg(test)]
#[path = "../../test/commands/settings.test.rs"]
mod tests;
