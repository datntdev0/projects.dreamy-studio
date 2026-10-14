use crate::commands::_blocking::run_blocking_with;
use crate::commands::_blocking::task_failure;
use crate::commands::_changed::emit_project_changed;
use crate::commands::_sources::app_projects;
use crate::commands::_sources::app_settings;
use crate::commands::_sources::app_sources;
use crate::commands::preproduction_lookbook::import_source;
use crate::commands::preproduction_lookbook::pick_image;
use crate::commands::project::run_blocking;
use crate::features::library::service::LibraryService;
use crate::features::pipeline::jobs::storybook::StorybookHost;
use crate::features::production::storybook::models::Storybook;
use crate::features::production::storybook::models::StorybookChapter;
use crate::features::production::storybook::models::StorybookFrameRequest;
use crate::features::production::storybook::models::StorybookFrameResult;
use crate::features::production::storybook::models::StorybookImportRequest;
use crate::features::production::storybook::models::StorybookRenderRequest;
use crate::features::production::storybook::models::StorybookSaveRequest;
use crate::features::production::storybook::render::StorybookGenerator;
use crate::features::production::storybook::service::StorybookWorkspace;
use crate::features::project::service::ProjectService;
use crate::features::project::service::ProjectWorkspace;
use crate::features::settings::repository::SettingsRepository;
use crate::features::workspace::session::WorkspaceSession;
use crate::mcp::sources::Sources;
use crate::models::error::AppResult;
use tauri::AppHandle;
use tauri::Manager;
use tauri::Runtime;
use tauri::async_runtime::spawn_blocking;

pub const STORYBOOK_MEDIA_SCHEME: &str = "dreamy-storybook";

const STORYBOOK_CHANGED_EVENT: &str = "storybook-changed";

pub struct AppStorybookHost<R: Runtime>(pub AppHandle<R>);

impl<R: Runtime> StorybookHost for AppStorybookHost<R> {
    fn projects(&self) -> AppResult<ProjectWorkspace> {
        app_projects(&self.0)
    }

    fn sources(&self) -> Result<Sources, String> {
        app_sources(&self.0)
    }

    fn settings(&self) -> SettingsRepository {
        app_settings(&self.0)
    }

    fn render_frame(&self, request: StorybookFrameRequest) -> AppResult<StorybookFrameResult> {
        let session = self.0.state::<WorkspaceSession>();
        self.0
            .state::<StorybookGenerator>()
            .render_frame(&session, request)
    }

    fn storybook_changed(&self, project_id: i64) {
        emit_storybook_changed(&self.0, project_id);
    }
}

fn storybook(
    service: &ProjectService,
    session: &WorkspaceSession,
) -> AppResult<StorybookWorkspace> {
    Ok(StorybookWorkspace::new(service.open(session)?))
}

#[tauri::command]
pub async fn production_storybook_get<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
) -> AppResult<Storybook> {
    run_blocking(app, move |service, session| {
        storybook(service, session)?.get(project_id)
    })
    .await
}

#[tauri::command]
pub async fn production_storybook_delete<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
) -> AppResult<()> {
    run_blocking(app, move |service, session| {
        storybook(service, session)?.delete(project_id)
    })
    .await
}

#[tauri::command]
pub async fn production_storybook_save<R: Runtime>(
    app: AppHandle<R>,
    request: StorybookSaveRequest,
) -> AppResult<StorybookChapter> {
    run_blocking(app, move |service, session| {
        storybook(service, session)?.save_beats(
            request.project_id,
            &request.chapter_id,
            request.beats,
        )
    })
    .await
}

#[tauri::command]
pub async fn production_storybook_render<R: Runtime>(
    app: AppHandle<R>,
    request: StorybookRenderRequest,
) -> AppResult<StorybookChapter> {
    run_blocking_with(app, task_failure, move |app| {
        let generator = app.state::<StorybookGenerator>();
        let session = app.state::<WorkspaceSession>();
        generator.render_beat(&session, request)
    })
    .await
}

#[tauri::command]
pub async fn production_storybook_pick<R: Runtime>(app: AppHandle<R>) -> Option<String> {
    let task = spawn_blocking(move || pick_image(&app));
    task.await.ok().flatten()
}

#[tauri::command]
pub async fn production_storybook_import<R: Runtime>(
    app: AppHandle<R>,
    request: StorybookImportRequest,
) -> AppResult<StorybookChapter> {
    run_blocking_with(app, task_failure, move |app| {
        let service = app.state::<ProjectService>();
        let library = app.state::<LibraryService>();
        let session = app.state::<WorkspaceSession>();
        let (path, _) = import_source(&library, &session, request.source)?;
        storybook(&service, &session)?.import_image(
            request.project_id,
            &request.chapter_id,
            request.beat_no,
            &path,
        )
    })
    .await
}

#[tauri::command]
pub async fn production_storybook_clear<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    chapter_id: String,
    beat_no: u32,
) -> AppResult<StorybookChapter> {
    run_blocking(app, move |service, session| {
        storybook(service, session)?.set_image(project_id, &chapter_id, beat_no, None)
    })
    .await
}

pub fn emit_storybook_changed<R: Runtime>(app: &AppHandle<R>, project_id: i64) {
    emit_project_changed(app, STORYBOOK_CHANGED_EVENT, project_id);
}

command_set!(
    production_storybook_get,
    production_storybook_delete,
    production_storybook_save,
    production_storybook_render,
    production_storybook_pick,
    production_storybook_import,
    production_storybook_clear,
);

#[cfg(test)]
#[path = "../../test/commands/production_storybook.test.rs"]
mod tests;
