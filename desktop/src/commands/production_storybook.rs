use crate::commands::project::run_blocking;
use crate::features::production::storybook::models::Storybook;
use crate::features::production::storybook::service::StorybookWorkspace;
use crate::models::error::AppResult;
use tauri::AppHandle;
use tauri::Runtime;

#[tauri::command]
pub async fn production_storybook_get<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
) -> AppResult<Storybook> {
    run_blocking(app, move |service, session| {
        StorybookWorkspace::new(service.open(session)?).get(project_id)
    })
    .await
}

command_set!(production_storybook_get);
