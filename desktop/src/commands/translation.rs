use crate::commands::blocking::run_blocking_with;
use crate::commands::blocking::task_failure;
use crate::features::novel::translation::models::DictInput;
use crate::features::novel::translation::models::DictPatch;
use crate::features::novel::translation::models::TranslationResult;
use crate::features::novel::translation::service::ChapterTranslation;
use crate::features::novel::translation::service::ChapterWrite;
use crate::features::novel::translation::service::DictChange;
use crate::features::novel::translation::service::NovelTranslation;
use crate::features::novel::translation::service::TranslationService;
use crate::features::novel::translation::warnings::TranslationWarning;
use crate::features::workspace::session::WorkspaceSession;
use tauri::AppHandle;
use tauri::Manager;
use tauri::Runtime;

pub fn get(
    service: &TranslationService,
    session: &WorkspaceSession,
    novel_id: i64,
    target: &str,
) -> TranslationResult<NovelTranslation> {
    service.open(session)?.get(novel_id, target)
}

pub fn warnings(
    service: &TranslationService,
    session: &WorkspaceSession,
    novel_id: i64,
    target: &str,
) -> TranslationResult<Vec<TranslationWarning>> {
    service.open(session)?.warnings(novel_id, target)
}

pub fn guidelines_save(
    service: &TranslationService,
    session: &WorkspaceSession,
    novel_id: i64,
    target: &str,
    text: &str,
) -> TranslationResult<bool> {
    service
        .open(session)?
        .guidelines_save(novel_id, target, text)
}

pub fn dict_add(
    service: &TranslationService,
    session: &WorkspaceSession,
    novel_id: i64,
    target: &str,
    input: DictInput,
) -> TranslationResult<DictChange> {
    service.open(session)?.dict_add(novel_id, target, input)
}

pub fn dict_update(
    service: &TranslationService,
    session: &WorkspaceSession,
    novel_id: i64,
    id: i64,
    patch: DictPatch,
) -> TranslationResult<DictChange> {
    service.open(session)?.dict_update(novel_id, id, patch)
}

pub fn dict_delete(
    service: &TranslationService,
    session: &WorkspaceSession,
    novel_id: i64,
    id: i64,
) -> TranslationResult<()> {
    service.open(session)?.dict_delete(novel_id, id)
}

pub fn clear(
    service: &TranslationService,
    session: &WorkspaceSession,
    novel_id: i64,
) -> TranslationResult<()> {
    service.open(session)?.clear(novel_id)
}

pub fn passage_save(
    service: &TranslationService,
    session: &WorkspaceSession,
    novel_id: i64,
    target: &str,
    chapter_id: &str,
    n: usize,
    text: &str,
) -> TranslationResult<ChapterTranslation> {
    service
        .open(session)?
        .passage_save(novel_id, target, chapter_id, n, text)
}

pub fn passage_dismiss(
    service: &TranslationService,
    session: &WorkspaceSession,
    novel_id: i64,
    target: &str,
    chapter_id: &str,
    n: usize,
) -> TranslationResult<ChapterTranslation> {
    service
        .open(session)?
        .passage_dismiss(novel_id, target, chapter_id, n)
}

pub fn entry_dismiss(
    service: &TranslationService,
    session: &WorkspaceSession,
    novel_id: i64,
    target: &str,
    chapter_id: &str,
    n: usize,
    entry_id: i64,
) -> TranslationResult<ChapterTranslation> {
    service
        .open(session)?
        .entry_dismiss(novel_id, target, chapter_id, n, entry_id)
}

pub fn note_save(
    service: &TranslationService,
    session: &WorkspaceSession,
    novel_id: i64,
    target: &str,
    chapter_id: &str,
    n: usize,
    text: &str,
) -> TranslationResult<ChapterTranslation> {
    service
        .open(session)?
        .note_save(novel_id, target, chapter_id, n, text)
}

pub fn chapter_write(
    service: &TranslationService,
    session: &WorkspaceSession,
    novel_id: i64,
    target: &str,
    chapter_id: &str,
    input: ChapterWrite,
) -> TranslationResult<Option<ChapterTranslation>> {
    service
        .open(session)?
        .chapter_write(novel_id, target, chapter_id, input)
}

async fn run_blocking<R: Runtime, T, F>(app: AppHandle<R>, job: F) -> TranslationResult<T>
where
    T: Send + 'static,
    F: FnOnce(&TranslationService, &WorkspaceSession) -> TranslationResult<T> + Send + 'static,
{
    run_blocking_with(app, task_failure, move |app| {
        let service = app.state::<TranslationService>();
        let session = app.state::<WorkspaceSession>();
        job(&service, &session)
    })
    .await
}

#[tauri::command]
pub async fn translation_get<R: Runtime>(
    app: AppHandle<R>,
    novel_id: i64,
    target: String,
) -> TranslationResult<NovelTranslation> {
    run_blocking(app, move |service, session| {
        get(service, session, novel_id, &target)
    })
    .await
}

#[tauri::command]
pub async fn translation_warnings<R: Runtime>(
    app: AppHandle<R>,
    novel_id: i64,
    target: String,
) -> TranslationResult<Vec<TranslationWarning>> {
    run_blocking(app, move |service, session| {
        warnings(service, session, novel_id, &target)
    })
    .await
}

#[tauri::command]
pub async fn translation_guidelines_save<R: Runtime>(
    app: AppHandle<R>,
    novel_id: i64,
    target: String,
    text: String,
) -> TranslationResult<bool> {
    run_blocking(app, move |service, session| {
        guidelines_save(service, session, novel_id, &target, &text)
    })
    .await
}

#[tauri::command]
pub async fn translation_dict_add<R: Runtime>(
    app: AppHandle<R>,
    novel_id: i64,
    target: String,
    input: DictInput,
) -> TranslationResult<DictChange> {
    run_blocking(app, move |service, session| {
        dict_add(service, session, novel_id, &target, input)
    })
    .await
}

#[tauri::command]
pub async fn translation_dict_update<R: Runtime>(
    app: AppHandle<R>,
    novel_id: i64,
    id: i64,
    patch: DictPatch,
) -> TranslationResult<DictChange> {
    run_blocking(app, move |service, session| {
        dict_update(service, session, novel_id, id, patch)
    })
    .await
}

#[tauri::command]
pub async fn translation_dict_delete<R: Runtime>(
    app: AppHandle<R>,
    novel_id: i64,
    id: i64,
) -> TranslationResult<()> {
    run_blocking(app, move |service, session| {
        dict_delete(service, session, novel_id, id)
    })
    .await
}

#[tauri::command]
pub async fn translation_clear<R: Runtime>(
    app: AppHandle<R>,
    novel_id: i64,
) -> TranslationResult<()> {
    run_blocking(app, move |service, session| {
        clear(service, session, novel_id)
    })
    .await
}

#[tauri::command]
pub async fn translation_passage_save<R: Runtime>(
    app: AppHandle<R>,
    novel_id: i64,
    target: String,
    chapter_id: String,
    n: usize,
    text: String,
) -> TranslationResult<ChapterTranslation> {
    run_blocking(app, move |service, session| {
        passage_save(service, session, novel_id, &target, &chapter_id, n, &text)
    })
    .await
}

#[tauri::command]
pub async fn translation_passage_dismiss<R: Runtime>(
    app: AppHandle<R>,
    novel_id: i64,
    target: String,
    chapter_id: String,
    n: usize,
) -> TranslationResult<ChapterTranslation> {
    run_blocking(app, move |service, session| {
        passage_dismiss(service, session, novel_id, &target, &chapter_id, n)
    })
    .await
}

#[tauri::command]
pub async fn translation_entry_dismiss<R: Runtime>(
    app: AppHandle<R>,
    novel_id: i64,
    target: String,
    chapter_id: String,
    n: usize,
    entry_id: i64,
) -> TranslationResult<ChapterTranslation> {
    run_blocking(app, move |service, session| {
        entry_dismiss(
            service,
            session,
            novel_id,
            &target,
            &chapter_id,
            n,
            entry_id,
        )
    })
    .await
}

#[tauri::command]
pub async fn translation_note_save<R: Runtime>(
    app: AppHandle<R>,
    novel_id: i64,
    target: String,
    chapter_id: String,
    n: usize,
    text: String,
) -> TranslationResult<ChapterTranslation> {
    run_blocking(app, move |service, session| {
        note_save(service, session, novel_id, &target, &chapter_id, n, &text)
    })
    .await
}

#[tauri::command]
pub async fn translation_chapter_write<R: Runtime>(
    app: AppHandle<R>,
    novel_id: i64,
    target: String,
    chapter_id: String,
    input: ChapterWrite,
) -> TranslationResult<Option<ChapterTranslation>> {
    run_blocking(app, move |service, session| {
        chapter_write(service, session, novel_id, &target, &chapter_id, input)
    })
    .await
}

command_set!(
    translation_get,
    translation_warnings,
    translation_guidelines_save,
    translation_dict_add,
    translation_dict_update,
    translation_dict_delete,
    translation_clear,
    translation_passage_save,
    translation_passage_dismiss,
    translation_entry_dismiss,
    translation_note_save,
    translation_chapter_write,
);
