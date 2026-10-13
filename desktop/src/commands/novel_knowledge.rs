use crate::commands::_blocking::run_blocking_with;
use crate::commands::_blocking::task_failure;
use crate::features::novel::knowledge::models::KnowledgeEdit;
use crate::features::novel::knowledge::models::KnowledgeEditResult;
use crate::features::novel::knowledge::models::KnowledgeResult;
use crate::features::novel::knowledge::models::WireKnowledge;
use crate::features::novel::knowledge::service::KnowledgeService;
use crate::features::workspace::session::WorkspaceSession;
use tauri::AppHandle;
use tauri::Manager;
use tauri::Runtime;

async fn run_blocking<R: Runtime, T, F>(app: AppHandle<R>, job: F) -> KnowledgeResult<T>
where
    T: Send + 'static,
    F: FnOnce(&KnowledgeService, &WorkspaceSession) -> KnowledgeResult<T> + Send + 'static,
{
    run_blocking_with(app, task_failure, move |app| {
        let service = app.state::<KnowledgeService>();
        let session = app.state::<WorkspaceSession>();
        job(&service, &session)
    })
    .await
}

#[tauri::command]
pub async fn novel_knowledge_get<R: Runtime>(
    app: AppHandle<R>,
    novel_id: i64,
    lang: String,
) -> KnowledgeResult<WireKnowledge> {
    run_blocking(app, move |service, session| {
        service.open(session)?.get(novel_id, &lang)
    })
    .await
}

#[tauri::command]
pub async fn novel_knowledge_edit<R: Runtime>(
    app: AppHandle<R>,
    novel_id: i64,
    lang: String,
    edits: Vec<KnowledgeEdit>,
) -> KnowledgeResult<KnowledgeEditResult> {
    run_blocking(app, move |service, session| {
        service.open(session)?.edit(novel_id, &lang, edits)
    })
    .await
}

#[tauri::command]
pub async fn novel_knowledge_clear<R: Runtime>(
    app: AppHandle<R>,
    novel_id: i64,
) -> KnowledgeResult<()> {
    run_blocking(app, move |service, session| {
        service.open(session)?.clear(novel_id)
    })
    .await
}

#[tauri::command]
pub async fn novel_knowledge_stale_accept<R: Runtime>(
    app: AppHandle<R>,
    novel_id: i64,
    lang: String,
    chapters: Vec<i64>,
) -> KnowledgeResult<WireKnowledge> {
    run_blocking(app, move |service, session| {
        service
            .open(session)?
            .stale_accept(novel_id, &lang, &chapters)
    })
    .await
}

command_set!(
    novel_knowledge_get,
    novel_knowledge_edit,
    novel_knowledge_stale_accept,
    novel_knowledge_clear,
);

#[cfg(test)]
#[path = "../../test/commands/novel_knowledge.test.rs"]
mod tests;
