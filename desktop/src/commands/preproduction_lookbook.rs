use crate::commands::_blocking::run_blocking_with;
use crate::commands::_blocking::task_failure;
use crate::commands::_changed::emit_project_changed;
use crate::commands::_sources::app_projects;
use crate::commands::_sources::app_settings;
use crate::commands::_sources::app_sources;
use crate::commands::project::run_blocking;
use crate::commands::workspace::picked_path;
use crate::features::library::models::LibraryError;
use crate::features::library::service::LibraryService;
use crate::features::pipeline::jobs::lookbook::LookbookHost;
use crate::features::pipeline::jobs::lookbook::random::random_description;
use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::models::LookbookGenerateRequest;
use crate::features::preproduction::lookbook::models::LookbookImage;
use crate::features::preproduction::lookbook::models::LookbookImportRequest;
use crate::features::preproduction::lookbook::models::LookbookImportSource;
use crate::features::preproduction::lookbook::models::LookbookRandomRequest;
use crate::features::preproduction::lookbook::models::LookbookSource;
use crate::features::preproduction::lookbook::render::LookbookGenerator;
use crate::features::preproduction::lookbook::service::LookbookWorkspace;
use crate::features::project::service::ProjectService;
use crate::features::project::service::ProjectWorkspace;
use crate::features::settings::repository::SettingsRepository;
use crate::features::workspace::session::WorkspaceSession;
use crate::mcp::sources::Sources;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use std::path::PathBuf;
use tauri::AppHandle;
use tauri::Manager;
use tauri::Runtime;
use tauri::async_runtime::spawn_blocking;
use tauri_plugin_dialog::DialogExt;

pub const LOOKBOOK_MEDIA_SCHEME: &str = "dreamy-lookbook";

const LOOKBOOK_CHANGED_EVENT: &str = "lookbook-changed";

const IMAGE_PICKER_LABEL: &str = "Images";
const IMAGE_EXTENSIONS: [&str; 4] = ["png", "jpg", "jpeg", "webp"];

pub struct AppLookbookHost<R: Runtime>(pub AppHandle<R>);

impl<R: Runtime> LookbookHost for AppLookbookHost<R> {
    fn projects(&self) -> AppResult<ProjectWorkspace> {
        app_projects(&self.0)
    }

    fn sources(&self) -> Result<Sources, String> {
        app_sources(&self.0)
    }

    fn settings(&self) -> SettingsRepository {
        app_settings(&self.0)
    }

    fn render_lookbook(&self, request: LookbookGenerateRequest) -> AppResult<LookbookImage> {
        let session = self.0.state::<WorkspaceSession>();
        self.0
            .state::<LookbookGenerator>()
            .render(&session, request)
    }

    fn lookbook_changed(&self, project_id: i64) {
        emit_lookbook_changed(&self.0, project_id);
    }
}

fn lookbook(service: &ProjectService, session: &WorkspaceSession) -> AppResult<LookbookWorkspace> {
    Ok(LookbookWorkspace::new(service.open(session)?))
}

fn library_failure(error: LibraryError) -> AppError {
    AppError::invalid(error.detail)
}

pub fn pick_image<R: Runtime>(app: &AppHandle<R>) -> Option<String> {
    let picked = app
        .dialog()
        .file()
        .add_filter(IMAGE_PICKER_LABEL, &IMAGE_EXTENSIONS)
        .blocking_pick_file();
    picked_path(picked)
}

fn library_image_path(
    library: &LibraryService,
    session: &WorkspaceSession,
    image_id: i64,
) -> AppResult<PathBuf> {
    library
        .open(session)
        .and_then(|workspace| workspace.image_path(image_id))
        .map_err(library_failure)
}

pub fn import_source(
    library: &LibraryService,
    session: &WorkspaceSession,
    source: LookbookImportSource,
) -> AppResult<(PathBuf, LookbookSource)> {
    match source {
        LookbookImportSource::File { path } => Ok((PathBuf::from(path), LookbookSource::Uploaded)),
        LookbookImportSource::Library { image_id } => Ok((
            library_image_path(library, session, image_id)?,
            LookbookSource::Library,
        )),
    }
}

pub fn get_book(
    service: &ProjectService,
    session: &WorkspaceSession,
    project_id: i64,
) -> AppResult<Option<LookbookBook>> {
    lookbook(service, session)?.get(project_id)
}

pub fn save_book(
    service: &ProjectService,
    session: &WorkspaceSession,
    project_id: i64,
    book: LookbookBook,
) -> AppResult<()> {
    lookbook(service, session)?.save(project_id, book)
}

pub fn import_image(
    service: &ProjectService,
    library: &LibraryService,
    session: &WorkspaceSession,
    request: LookbookImportRequest,
) -> AppResult<LookbookImage> {
    let (path, origin) = import_source(library, session, request.source)?;
    lookbook(service, session)?.import(
        request.project_id,
        &request.entry_id,
        &request.variant_id,
        &path,
        origin,
    )
}

#[tauri::command]
pub async fn lookbook_get<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
) -> AppResult<Option<LookbookBook>> {
    run_blocking(app, move |service, session| {
        get_book(service, session, project_id)
    })
    .await
}

#[tauri::command]
pub async fn lookbook_save<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    book: LookbookBook,
) -> AppResult<()> {
    run_blocking(app, move |service, session| {
        save_book(service, session, project_id, book)
    })
    .await
}

#[tauri::command]
pub async fn lookbook_generate<R: Runtime>(
    app: AppHandle<R>,
    request: LookbookGenerateRequest,
) -> AppResult<LookbookImage> {
    run_blocking_with(app, task_failure, move |app| {
        let generator = app.state::<LookbookGenerator>();
        let session = app.state::<WorkspaceSession>();
        generator.render(&session, request)
    })
    .await
}

#[tauri::command]
pub async fn lookbook_random<R: Runtime>(
    app: AppHandle<R>,
    request: LookbookRandomRequest,
) -> AppResult<String> {
    run_blocking_with(app, task_failure, move |app| {
        random_description(&AppLookbookHost(app.clone()), &request)
    })
    .await
}

#[tauri::command]
pub async fn lookbook_pick<R: Runtime>(app: AppHandle<R>) -> Option<String> {
    let task = spawn_blocking(move || pick_image(&app));
    task.await.ok().flatten()
}

#[tauri::command]
pub async fn lookbook_import<R: Runtime>(
    app: AppHandle<R>,
    request: LookbookImportRequest,
) -> AppResult<LookbookImage> {
    run_blocking_with(app, task_failure, move |app| {
        let service = app.state::<ProjectService>();
        let library = app.state::<LibraryService>();
        let session = app.state::<WorkspaceSession>();
        import_image(&service, &library, &session, request)
    })
    .await
}

pub fn emit_lookbook_changed<R: Runtime>(app: &AppHandle<R>, project_id: i64) {
    emit_project_changed(app, LOOKBOOK_CHANGED_EVENT, project_id);
}

command_set!(
    lookbook_get,
    lookbook_save,
    lookbook_generate,
    lookbook_random,
    lookbook_pick,
    lookbook_import,
);

#[cfg(test)]
#[path = "../../test/commands/preproduction_lookbook.test.rs"]
mod tests;
