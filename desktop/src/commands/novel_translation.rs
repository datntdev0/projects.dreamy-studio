use crate::commands::_blocking::run_blocking_with;
use crate::commands::_blocking::task_failure;
use crate::commands::_scope::WorkspaceScope;
use crate::features::novel::translation::models::DictInput;
use crate::features::novel::translation::models::DictPatch;
use crate::features::novel::translation::models::DictTerm;
use crate::features::novel::translation::models::TermPassage;
use crate::features::novel::translation::models::TranslationResult;
use crate::features::novel::translation::service::ChapterTranslation;
use crate::features::novel::translation::service::ChapterWrite;
use crate::features::novel::translation::service::DictChange;
use crate::features::novel::translation::service::NovelTranslation;
use crate::features::novel::translation::service::TranslationService;
use crate::features::novel::translation::warnings::TranslationWarning;
use crate::features::workspace::session::WorkspaceSession;
use std::collections::BTreeMap;
use tauri::Manager;
use tauri::Runtime;

async fn run_blocking<R: Runtime, T, F>(app: WorkspaceScope<R>, job: F) -> TranslationResult<T>
where
    T: Send + 'static,
    F: FnOnce(&TranslationService, &WorkspaceSession) -> TranslationResult<T> + Send + 'static,
{
    run_blocking_with(app, task_failure, move |app| {
        let service = app.state::<TranslationService>();
        job(&service, app.session())
    })
    .await
}

#[tauri::command]
pub async fn novel_translation_get<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
    target: String,
) -> TranslationResult<NovelTranslation> {
    run_blocking(app, move |service, session| {
        service.open(session)?.get(novel_id, &target)
    })
    .await
}

#[tauri::command]
pub async fn novel_translation_warnings<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
    target: String,
) -> TranslationResult<Vec<TranslationWarning>> {
    run_blocking(app, move |service, session| {
        service.open(session)?.warnings(novel_id, &target)
    })
    .await
}

#[tauri::command]
pub async fn novel_translation_guidelines_save<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
    target: String,
    text: String,
) -> TranslationResult<bool> {
    run_blocking(app, move |service, session| {
        service
            .open(session)?
            .guidelines_save(novel_id, &target, &text)
    })
    .await
}

#[tauri::command]
pub async fn novel_translation_dict_add<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
    target: String,
    input: DictInput,
) -> TranslationResult<DictChange> {
    run_blocking(app, move |service, session| {
        service.open(session)?.dict_add(novel_id, &target, input)
    })
    .await
}

#[tauri::command]
pub async fn novel_translation_dict_update<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
    id: i64,
    patch: DictPatch,
) -> TranslationResult<DictChange> {
    run_blocking(app, move |service, session| {
        service.open(session)?.dict_update(novel_id, id, patch)
    })
    .await
}

#[tauri::command]
pub async fn novel_translation_dict_delete<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
    id: i64,
) -> TranslationResult<()> {
    run_blocking(app, move |service, session| {
        service.open(session)?.dict_delete(novel_id, id)
    })
    .await
}

#[tauri::command]
pub async fn novel_translation_dict_clear<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
) -> TranslationResult<()> {
    run_blocking(app, move |service, session| {
        service.open(session)?.dict_clear(novel_id)
    })
    .await
}

#[tauri::command]
pub async fn novel_translation_dict_counts<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
) -> TranslationResult<BTreeMap<String, usize>> {
    run_blocking(app, move |service, session| {
        service.open(session)?.dict_counts(novel_id)
    })
    .await
}

#[tauri::command]
pub async fn novel_translation_dict_exclude<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
    target: String,
    input: DictInput,
) -> TranslationResult<()> {
    run_blocking(app, move |service, session| {
        service
            .open(session)?
            .dict_exclude(novel_id, &target, input)
    })
    .await
}

#[tauri::command]
pub async fn novel_translation_dict_passages<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
    target: String,
    src: String,
) -> TranslationResult<Vec<TermPassage>> {
    run_blocking(app, move |service, session| {
        service
            .open(session)?
            .dict_passages(novel_id, &target, &src)
    })
    .await
}

#[tauri::command]
pub async fn novel_translation_dict_restore<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
    src: String,
) -> TranslationResult<()> {
    run_blocking(app, move |service, session| {
        service.open(session)?.dict_restore(novel_id, &src)
    })
    .await
}

#[tauri::command]
pub async fn novel_translation_dict_terms<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
) -> TranslationResult<Vec<DictTerm>> {
    run_blocking(app, move |service, session| {
        service.open(session)?.dict_terms(novel_id)
    })
    .await
}

#[tauri::command]
pub async fn novel_translation_clear<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
) -> TranslationResult<()> {
    run_blocking(app, move |service, session| {
        service.open(session)?.clear(novel_id)
    })
    .await
}

#[tauri::command]
pub async fn novel_translation_passage_save<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
    target: String,
    chapter_id: String,
    n: usize,
    text: String,
) -> TranslationResult<ChapterTranslation> {
    run_blocking(app, move |service, session| {
        service
            .open(session)?
            .passage_save(novel_id, &target, &chapter_id, n, &text)
    })
    .await
}

#[tauri::command]
pub async fn novel_translation_passage_dismiss<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
    target: String,
    chapter_id: String,
    n: usize,
) -> TranslationResult<ChapterTranslation> {
    run_blocking(app, move |service, session| {
        service
            .open(session)?
            .passage_dismiss(novel_id, &target, &chapter_id, n)
    })
    .await
}

#[tauri::command]
pub async fn novel_translation_entry_dismiss<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
    target: String,
    chapter_id: String,
    n: usize,
    entry_id: i64,
) -> TranslationResult<ChapterTranslation> {
    run_blocking(app, move |service, session| {
        service
            .open(session)?
            .entry_dismiss(novel_id, &target, &chapter_id, n, entry_id)
    })
    .await
}

#[tauri::command]
pub async fn novel_translation_note_save<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
    target: String,
    chapter_id: String,
    n: usize,
    text: String,
) -> TranslationResult<ChapterTranslation> {
    run_blocking(app, move |service, session| {
        service
            .open(session)?
            .note_save(novel_id, &target, &chapter_id, n, &text)
    })
    .await
}

#[tauri::command]
pub async fn novel_translation_chapter_write<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
    target: String,
    chapter_id: String,
    input: ChapterWrite,
) -> TranslationResult<Option<ChapterTranslation>> {
    run_blocking(app, move |service, session| {
        service
            .open(session)?
            .chapter_write(novel_id, &target, &chapter_id, input)
    })
    .await
}

command_set!(
    novel_translation_get,
    novel_translation_warnings,
    novel_translation_guidelines_save,
    novel_translation_dict_add,
    novel_translation_dict_update,
    novel_translation_dict_delete,
    novel_translation_dict_clear,
    novel_translation_dict_counts,
    novel_translation_dict_exclude,
    novel_translation_dict_passages,
    novel_translation_dict_restore,
    novel_translation_dict_terms,
    novel_translation_clear,
    novel_translation_passage_save,
    novel_translation_passage_dismiss,
    novel_translation_entry_dismiss,
    novel_translation_note_save,
    novel_translation_chapter_write,
);

#[cfg(test)]
#[path = "../../test/commands/novel_translation.test.rs"]
mod tests;
