use crate::commands::blocking::run_blocking_with;
use crate::commands::blocking::task_failure;
use crate::commands::workspace::picked_path;
use crate::features::artstyle::models::ArtGenerateRequest;
use crate::features::artstyle::models::ArtGenerateResult;
use crate::features::artstyle::models::ArtStyle;
use crate::features::artstyle::service::ArtStyleService;
use crate::features::workspace::session::WorkspaceSession;
use crate::models::error::AppError;
use crate::models::error::AppErrorCode;
use crate::models::error::AppResult;
use crate::shared::slug::slug;
use std::path::Path;
use std::path::PathBuf;
use tauri::AppHandle;
use tauri::Manager;
use tauri::Runtime;
use tauri_plugin_dialog::DialogExt;

const PICKER_LABEL: &str = "Art style";
const STYLE_EXTENSION: &str = "json";
const EXPORT_SUFFIX: &str = ".dstyle.json";

fn workspace_dir<R: Runtime>(app: &AppHandle<R>) -> AppResult<PathBuf> {
    app.state::<WorkspaceSession>()
        .current()
        .map(|current| PathBuf::from(current.path))
        .ok_or_else(|| AppError::new(AppErrorCode::NoWorkspace, "no workspace is open"))
}

async fn run_styles<R, T, F>(app: AppHandle<R>, job: F) -> AppResult<T>
where
    R: Runtime,
    T: Send + 'static,
    F: FnOnce(&AppHandle<R>, &ArtStyleService, &Path) -> AppResult<T> + Send + 'static,
{
    run_blocking_with(app, task_failure, move |app| {
        let dir = workspace_dir(app)?;
        let service = app.state::<ArtStyleService>();
        job(app, &service, &dir)
    })
    .await
}

fn pick_style<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    let picked = app
        .dialog()
        .file()
        .add_filter(PICKER_LABEL, &[STYLE_EXTENSION])
        .blocking_pick_file();
    picked_path(picked).map(PathBuf::from)
}

fn pick_export_path<R: Runtime>(app: &AppHandle<R>, style: &ArtStyle) -> Option<PathBuf> {
    let picked = app
        .dialog()
        .file()
        .add_filter(PICKER_LABEL, &[STYLE_EXTENSION])
        .set_file_name(format!("{}{EXPORT_SUFFIX}", slug(&style.name)))
        .blocking_save_file();
    picked_path(picked).map(PathBuf::from)
}

fn export_style<R: Runtime>(
    app: &AppHandle<R>,
    service: &ArtStyleService,
    dir: &Path,
    id: &str,
) -> AppResult<Option<String>> {
    let style = service.find(dir, id)?;
    let Some(path) = pick_export_path(app, &style) else {
        return Ok(None);
    };
    service.export(dir, id, &path)?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[tauri::command]
pub async fn art_style_list<R: Runtime>(app: AppHandle<R>) -> AppResult<Vec<ArtStyle>> {
    run_styles(app, |_, service, dir| service.list(dir)).await
}

#[tauri::command]
pub async fn art_style_save<R: Runtime>(app: AppHandle<R>, style: ArtStyle) -> AppResult<ArtStyle> {
    run_styles(app, move |_, service, dir| service.save(dir, style)).await
}

#[tauri::command]
pub async fn art_style_delete<R: Runtime>(app: AppHandle<R>, id: String) -> AppResult<()> {
    run_styles(app, move |_, service, dir| service.delete(dir, &id)).await
}

#[tauri::command]
pub async fn art_style_import<R: Runtime>(app: AppHandle<R>) -> AppResult<Option<ArtStyle>> {
    run_styles(app, |app, service, dir| {
        pick_style(app)
            .map(|path| service.import(dir, &path))
            .transpose()
    })
    .await
}

#[tauri::command]
pub async fn art_style_export<R: Runtime>(
    app: AppHandle<R>,
    id: String,
) -> AppResult<Option<String>> {
    run_styles(app, move |app, service, dir| {
        export_style(app, service, dir, &id)
    })
    .await
}

#[tauri::command]
pub async fn art_style_generate<R: Runtime>(
    app: AppHandle<R>,
    request: ArtGenerateRequest,
) -> AppResult<ArtGenerateResult> {
    run_styles(app, move |_, service, dir| service.generate(dir, request)).await
}

command_set!(
    art_style_list,
    art_style_save,
    art_style_delete,
    art_style_import,
    art_style_export,
    art_style_generate,
);
