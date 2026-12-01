use crate::commands::blocking::run_blocking_with;
use crate::commands::project::run_blocking;
use crate::commands::project::task_failure;
use crate::commands::workspace::picked_path;
use crate::features::character::models::CharacterBook;
use crate::features::character::models::CharacterSheetTask;
use crate::features::character::models::SheetFile;
use crate::features::character::models::SheetImportRequest;
use crate::features::character::models::SheetImportSource;
use crate::features::character::models::SheetSource;
use crate::features::character::service::CharacterWorkspace;
use crate::features::library::models::LibraryError;
use crate::features::library::service::LibraryService;
use crate::features::pipeline::job::TaskOutcome;
use crate::features::pipeline::jobs::character_sheet::CharacterSheetGenerator;
use crate::features::pipeline::log::RunLog;
use crate::features::project::models::ProjectError;
use crate::features::project::models::ProjectErrorCode;
use crate::features::project::models::ProjectResult;
use crate::features::project::service::ProjectService;
use crate::features::workspace::session::WorkspaceSession;
use std::path::Path;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use tauri::AppHandle;
use tauri::Manager;
use tauri::Runtime;
use tauri::async_runtime::spawn_blocking;
use tauri_plugin_dialog::DialogExt;

pub const CHARACTER_MEDIA_SCHEME: &str = "dreamy-character";

const SHEET_PICKER_LABEL: &str = "Images";
const SHEET_EXTENSIONS: [&str; 4] = ["png", "jpg", "jpeg", "webp"];
const SHEET_TASK_LABEL: &str = "character sheet";

fn character(
    service: &ProjectService,
    session: &WorkspaceSession,
) -> ProjectResult<CharacterWorkspace> {
    Ok(CharacterWorkspace::new(service.open(session)?))
}

fn library_failure(error: LibraryError) -> ProjectError {
    ProjectError::invalid(error.detail)
}

fn pick_sheet<R: Runtime>(app: &AppHandle<R>) -> Option<String> {
    let picked = app
        .dialog()
        .file()
        .add_filter(SHEET_PICKER_LABEL, &SHEET_EXTENSIONS)
        .blocking_pick_file();
    picked_path(picked)
}

fn library_image_path(
    library: &LibraryService,
    session: &WorkspaceSession,
    image_id: i64,
) -> ProjectResult<PathBuf> {
    library
        .open(session)
        .and_then(|workspace| workspace.image_path(image_id))
        .map_err(library_failure)
}

fn import_source(
    library: &LibraryService,
    session: &WorkspaceSession,
    source: SheetImportSource,
) -> ProjectResult<(PathBuf, SheetSource)> {
    match source {
        SheetImportSource::File { path } => Ok((PathBuf::from(path), SheetSource::Uploaded)),
        SheetImportSource::Library { image_id } => Ok((
            library_image_path(library, session, image_id)?,
            SheetSource::Library,
        )),
    }
}

fn render_failure(outcome: TaskOutcome) -> ProjectError {
    match outcome {
        TaskOutcome::Failed(detail) => ProjectError::new(ProjectErrorCode::BackendFailed, detail),
        TaskOutcome::Cancelled => ProjectError::new(ProjectErrorCode::BackendFailed, "cancelled"),
    }
}

pub fn generate_sheet(
    generator: &CharacterSheetGenerator,
    session: &WorkspaceSession,
    project_id: i64,
    sheet: CharacterSheetTask,
) -> ProjectResult<SheetFile> {
    let renderer = generator.open(session, project_id)?;
    renderer.validate(&sheet)?;
    let log = RunLog::none().task(0, SHEET_TASK_LABEL);
    renderer
        .run(&sheet, &log, &|_| {}, &AtomicBool::new(false))
        .map_err(render_failure)
}

pub fn get_book(
    service: &ProjectService,
    session: &WorkspaceSession,
    project_id: i64,
) -> ProjectResult<Option<CharacterBook>> {
    character(service, session)?.get(project_id)
}

pub fn save_book(
    service: &ProjectService,
    session: &WorkspaceSession,
    project_id: i64,
    book: CharacterBook,
) -> ProjectResult<()> {
    character(service, session)?.save(project_id, book)
}

pub fn import_sheet(
    service: &ProjectService,
    library: &LibraryService,
    session: &WorkspaceSession,
    request: SheetImportRequest,
) -> ProjectResult<SheetFile> {
    let (path, origin) = import_source(library, session, request.source)?;
    character(service, session)?.sheet_import(
        request.project_id,
        &request.character_id,
        &request.outfit_id,
        Path::new(&path),
        origin,
    )
}

pub fn sheet_latest(
    service: &ProjectService,
    session: &WorkspaceSession,
    project_id: i64,
    character_id: String,
    outfit_id: String,
) -> ProjectResult<Option<SheetFile>> {
    character(service, session)?.sheet_result(project_id, &character_id, &outfit_id)
}

#[tauri::command]
pub async fn character_get<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
) -> ProjectResult<Option<CharacterBook>> {
    run_blocking(app, move |service, session| {
        get_book(service, session, project_id)
    })
    .await
}

#[tauri::command]
pub async fn character_save<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    book: CharacterBook,
) -> ProjectResult<()> {
    run_blocking(app, move |service, session| {
        save_book(service, session, project_id, book)
    })
    .await
}

#[tauri::command]
pub async fn character_sheet_pick<R: Runtime>(app: AppHandle<R>) -> Option<String> {
    let task = spawn_blocking(move || pick_sheet(&app));
    task.await.ok().flatten()
}

#[tauri::command]
pub async fn character_sheet_import<R: Runtime>(
    app: AppHandle<R>,
    request: SheetImportRequest,
) -> ProjectResult<SheetFile> {
    run_blocking_with(app, task_failure, move |app| {
        let service = app.state::<ProjectService>();
        let library = app.state::<LibraryService>();
        let session = app.state::<WorkspaceSession>();
        import_sheet(&service, &library, &session, request)
    })
    .await
}

#[tauri::command]
pub async fn character_sheet_result<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    character_id: String,
    outfit_id: String,
) -> ProjectResult<Option<SheetFile>> {
    run_blocking(app, move |service, session| {
        sheet_latest(service, session, project_id, character_id, outfit_id)
    })
    .await
}

#[tauri::command]
pub async fn character_sheet_generate<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    sheet: CharacterSheetTask,
) -> ProjectResult<SheetFile> {
    run_blocking_with(app, task_failure, move |app| {
        let generator = app.state::<CharacterSheetGenerator>();
        let session = app.state::<WorkspaceSession>();
        generate_sheet(&generator, &session, project_id, sheet)
    })
    .await
}
