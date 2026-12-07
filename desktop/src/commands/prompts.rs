use crate::commands::project::run_blocking;
use crate::features::project::service::ProjectService;
use crate::features::prompts::models::PromptTemplatesFile;
use crate::features::prompts::service::PromptWorkspace;
use crate::features::workspace::session::WorkspaceSession;
use crate::models::error::AppResult;
use tauri::AppHandle;
use tauri::Runtime;

fn prompts(service: &ProjectService, session: &WorkspaceSession) -> AppResult<PromptWorkspace> {
    Ok(PromptWorkspace::new(service.open(session)?))
}

#[tauri::command]
pub async fn prompt_templates_get<R: Runtime>(app: AppHandle<R>) -> AppResult<PromptTemplatesFile> {
    run_blocking(app, |service, session| prompts(service, session)?.get()).await
}

#[tauri::command]
pub async fn prompt_templates_save<R: Runtime>(
    app: AppHandle<R>,
    file: PromptTemplatesFile,
) -> AppResult<()> {
    run_blocking(app, move |service, session| {
        prompts(service, session)?.save(file)
    })
    .await
}

command_set!(prompt_templates_get, prompt_templates_save);
