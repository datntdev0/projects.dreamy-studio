use crate::commands::_blocking::run_blocking_with;
use crate::commands::_blocking::task_failure;
use crate::commands::project::run_blocking;
use crate::features::project::service::ProjectService;
use crate::features::storyboard::models::HifiGenerateRequest;
use crate::features::storyboard::models::HifiGenerateResult;
use crate::features::storyboard::models::Storyboard;
use crate::features::storyboard::models::StoryboardCutRequest;
use crate::features::storyboard::models::StoryboardFrame;
use crate::features::storyboard::models::StoryboardHifi;
use crate::features::storyboard::models::StoryboardRenderRequest;
use crate::features::storyboard::models::StoryboardRenderResult;
use crate::features::storyboard::render::StoryboardGenerator;
use crate::features::storyboard::service::StoryboardWorkspace;
use crate::features::workspace::session::WorkspaceSession;
use crate::models::error::AppResult;
use tauri::AppHandle;
use tauri::Manager;
use tauri::Runtime;

pub const STORYBOARD_MEDIA_SCHEME: &str = "dreamy-storyboard";

fn storyboard(
    service: &ProjectService,
    session: &WorkspaceSession,
) -> AppResult<StoryboardWorkspace> {
    Ok(StoryboardWorkspace::new(service.open(session)?))
}

pub fn get_board(
    service: &ProjectService,
    session: &WorkspaceSession,
    project_id: i64,
) -> AppResult<Option<Storyboard>> {
    storyboard(service, session)?.get(project_id)
}

pub fn save_board(
    service: &ProjectService,
    session: &WorkspaceSession,
    project_id: i64,
    board: Storyboard,
) -> AppResult<()> {
    storyboard(service, session)?.save(project_id, board)
}

pub fn cut_sheet(
    service: &ProjectService,
    session: &WorkspaceSession,
    request: StoryboardCutRequest,
) -> AppResult<Vec<StoryboardFrame>> {
    storyboard(service, session)?.cut(request)
}

pub fn get_hifi(
    service: &ProjectService,
    session: &WorkspaceSession,
    project_id: i64,
) -> AppResult<StoryboardHifi> {
    storyboard(service, session)?.get_hifi(project_id)
}

pub fn save_hifi(
    service: &ProjectService,
    session: &WorkspaceSession,
    project_id: i64,
    hifi: StoryboardHifi,
) -> AppResult<()> {
    storyboard(service, session)?.save_hifi(project_id, hifi)
}

#[tauri::command]
pub async fn storyboard_get<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
) -> AppResult<Option<Storyboard>> {
    run_blocking(app, move |service, session| {
        get_board(service, session, project_id)
    })
    .await
}

#[tauri::command]
pub async fn storyboard_save<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    board: Storyboard,
) -> AppResult<()> {
    run_blocking(app, move |service, session| {
        save_board(service, session, project_id, board)
    })
    .await
}

#[tauri::command]
pub async fn storyboard_render<R: Runtime>(
    app: AppHandle<R>,
    request: StoryboardRenderRequest,
) -> AppResult<StoryboardRenderResult> {
    run_blocking_with(app, task_failure, move |app| {
        let generator = app.state::<StoryboardGenerator>();
        let session = app.state::<WorkspaceSession>();
        generator.render(&session, request)
    })
    .await
}

#[tauri::command]
pub async fn storyboard_cut<R: Runtime>(
    app: AppHandle<R>,
    request: StoryboardCutRequest,
) -> AppResult<Vec<StoryboardFrame>> {
    run_blocking_with(app, task_failure, move |app| {
        let service = app.state::<ProjectService>();
        let session = app.state::<WorkspaceSession>();
        cut_sheet(&service, &session, request)
    })
    .await
}

#[tauri::command]
pub async fn storyboard_hifi_get<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
) -> AppResult<StoryboardHifi> {
    run_blocking(app, move |service, session| {
        get_hifi(service, session, project_id)
    })
    .await
}

#[tauri::command]
pub async fn storyboard_hifi_save<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    hifi: StoryboardHifi,
) -> AppResult<()> {
    run_blocking(app, move |service, session| {
        save_hifi(service, session, project_id, hifi)
    })
    .await
}

#[tauri::command]
pub async fn storyboard_hifi_generate<R: Runtime>(
    app: AppHandle<R>,
    request: HifiGenerateRequest,
) -> AppResult<HifiGenerateResult> {
    run_blocking_with(app, task_failure, move |app| {
        let generator = app.state::<StoryboardGenerator>();
        let session = app.state::<WorkspaceSession>();
        generator.generate_hifi(&session, request)
    })
    .await
}

command_set!(
    storyboard_get,
    storyboard_save,
    storyboard_render,
    storyboard_cut,
    storyboard_hifi_get,
    storyboard_hifi_save,
    storyboard_hifi_generate,
);
