use crate::commands::_blocking::run_blocking_with;
use crate::commands::_blocking::task_failure;
use crate::commands::_scope::WorkspaceScope;
use crate::commands::workspace::picked_path;
use crate::features::novel::models::ChapterMatch;
use crate::features::novel::models::ChapterRow;
use crate::features::novel::models::ExportSummary;
use crate::features::novel::models::InspectEvent;
use crate::features::novel::models::InspectSink;
use crate::features::novel::models::NovelInput;
use crate::features::novel::models::NovelPatch;
use crate::features::novel::models::NovelResult;
use crate::features::novel::models::NovelSummary;
use crate::features::novel::models::PackageSummary;
use crate::features::novel::models::ParagraphRow;
use crate::features::novel::package::EXPORT_EXTENSION;
use crate::features::novel::package::PACKAGE_EXTENSIONS;
use crate::features::novel::package::inspect_path;
use crate::features::novel::service::NovelService;
use crate::features::novel::service::cover_data_url;
use crate::features::workspace::session::WorkspaceSession;
use std::path::Path;
use tauri::AppHandle;
use tauri::Manager;
use tauri::Runtime;
use tauri::async_runtime::spawn_blocking;
use tauri::ipc::Channel;
use tauri_plugin_dialog::DialogExt;

const PICKER_LABEL: &str = "Dreamy Studio novel package";

pub trait InspectTarget {
    fn deliver(&self, event: InspectEvent) -> Result<(), String>;
}

impl InspectTarget for Channel<InspectEvent> {
    fn deliver(&self, event: InspectEvent) -> Result<(), String> {
        self.send(event).map_err(|error| error.to_string())
    }
}

pub struct InspectChannelSink<T: InspectTarget> {
    target: T,
}

impl<T: InspectTarget> InspectChannelSink<T> {
    pub fn new(target: T) -> Self {
        Self { target }
    }
}

impl<T: InspectTarget> InspectSink for InspectChannelSink<T> {
    fn emit(&self, event: InspectEvent) {
        if let Err(error) = self.target.deliver(event) {
            eprintln!("cannot forward inspect event: {error}");
        }
    }
}

pub fn inspect_package(path: &str, sink: &dyn InspectSink) -> NovelResult<PackageSummary> {
    let (mut reader, package) = inspect_path(Path::new(path), sink)?;
    let mut summary = package.summary();
    if let Some(cover) = &package.cover
        && let Ok(bytes) = reader.read_cover(cover)
    {
        summary.cover = Some(cover_data_url(cover.kind, &bytes));
    }
    Ok(summary)
}

fn pick_export_path<R: Runtime>(app: &AppHandle<R>, file_name: String) -> Option<String> {
    let picked = app
        .dialog()
        .file()
        .add_filter(PICKER_LABEL, &[EXPORT_EXTENSION])
        .set_file_name(file_name)
        .blocking_save_file();
    picked_path(picked)
}

fn pick_package<R: Runtime>(app: &AppHandle<R>) -> Option<String> {
    let picked = app
        .dialog()
        .file()
        .add_filter(PICKER_LABEL, &PACKAGE_EXTENSIONS)
        .blocking_pick_file();
    picked_path(picked)
}

async fn run_blocking<R: Runtime, T, F>(app: WorkspaceScope<R>, job: F) -> NovelResult<T>
where
    T: Send + 'static,
    F: FnOnce(&NovelService, &WorkspaceSession) -> NovelResult<T> + Send + 'static,
{
    run_blocking_with(app, task_failure, move |app| {
        let service = app.state::<NovelService>();
        job(&service, app.session())
    })
    .await
}

#[tauri::command]
pub async fn novel_list<R: Runtime>(app: WorkspaceScope<R>) -> NovelResult<Vec<NovelSummary>> {
    run_blocking(app, |service, session| service.open(session)?.list()).await
}

#[tauri::command]
pub async fn novel_create<R: Runtime>(
    app: WorkspaceScope<R>,
    input: NovelInput,
) -> NovelResult<NovelSummary> {
    run_blocking(app, move |service, session| {
        service.open(session)?.create(input)
    })
    .await
}

#[tauri::command]
pub async fn novel_update<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
    patch: NovelPatch,
) -> NovelResult<NovelSummary> {
    run_blocking(app, move |service, session| {
        service.open(session)?.update(id, patch)
    })
    .await
}

#[tauri::command]
pub async fn novel_delete<R: Runtime>(app: WorkspaceScope<R>, ids: Vec<i64>) -> NovelResult<usize> {
    run_blocking(app, move |service, session| {
        service.open(session)?.delete(&ids)
    })
    .await
}

#[tauri::command]
pub async fn novel_cover_get<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
) -> NovelResult<Option<String>> {
    run_blocking(app, move |service, session| {
        service.open(session)?.cover_get(id)
    })
    .await
}

#[tauri::command]
pub async fn novel_cover_set<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
    data_url: String,
) -> NovelResult<NovelSummary> {
    run_blocking(app, move |service, session| {
        service.open(session)?.cover_set(id, &data_url)
    })
    .await
}

#[tauri::command]
pub async fn novel_cover_clear<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
) -> NovelResult<NovelSummary> {
    run_blocking(app, move |service, session| {
        service.open(session)?.cover_clear(id)
    })
    .await
}

#[tauri::command]
pub async fn novel_chapters<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
) -> NovelResult<Vec<ChapterRow>> {
    run_blocking(app, move |service, session| {
        service.open(session)?.chapters(novel_id)
    })
    .await
}

#[tauri::command]
pub async fn novel_chapter_read<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
    chapter_id: String,
) -> NovelResult<Vec<ParagraphRow>> {
    run_blocking(app, move |service, session| {
        service.open(session)?.chapter_read(novel_id, &chapter_id)
    })
    .await
}

#[tauri::command]
pub async fn novel_search<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
    query: String,
) -> NovelResult<Vec<ChapterMatch>> {
    run_blocking(app, move |service, session| {
        service.open(session)?.search(novel_id, &query)
    })
    .await
}

#[tauri::command]
pub async fn novel_paragraph_update<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
    chapter_id: String,
    n: usize,
    text: String,
) -> NovelResult<ChapterRow> {
    run_blocking(app, move |service, session| {
        service
            .open(session)?
            .paragraph_update(novel_id, &chapter_id, n, &text)
    })
    .await
}

#[tauri::command]
pub async fn novel_chapter_write<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
    chapter_id: String,
    text: String,
) -> NovelResult<ChapterRow> {
    run_blocking(app, move |service, session| {
        service
            .open(session)?
            .chapter_write(novel_id, &chapter_id, &text)
    })
    .await
}

#[tauri::command]
pub async fn novel_chapter_add<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
    title: String,
    after_seq: Option<i64>,
) -> NovelResult<ChapterRow> {
    run_blocking(app, move |service, session| {
        service
            .open(session)?
            .chapter_add(novel_id, &title, after_seq)
    })
    .await
}

#[tauri::command]
pub async fn novel_chapter_rename<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
    chapter_id: String,
    title: String,
) -> NovelResult<ChapterRow> {
    run_blocking(app, move |service, session| {
        service
            .open(session)?
            .chapter_rename(novel_id, &chapter_id, &title)
    })
    .await
}

#[tauri::command]
pub async fn novel_chapter_delete<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
    chapter_id: String,
) -> NovelResult<Vec<ChapterRow>> {
    run_blocking(app, move |service, session| {
        service.open(session)?.chapter_delete(novel_id, &chapter_id)
    })
    .await
}

#[tauri::command]
pub async fn novel_chapter_move<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
    chapter_id: String,
    to_seq: i64,
) -> NovelResult<Vec<ChapterRow>> {
    run_blocking(app, move |service, session| {
        service
            .open(session)?
            .chapter_move(novel_id, &chapter_id, to_seq)
    })
    .await
}

#[tauri::command]
pub async fn novel_paragraph_add<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: i64,
    chapter_id: String,
    text: String,
) -> NovelResult<ChapterRow> {
    run_blocking(app, move |service, session| {
        service
            .open(session)?
            .paragraph_add(novel_id, &chapter_id, &text)
    })
    .await
}

#[tauri::command]
pub async fn novel_package_pick<R: Runtime>(app: WorkspaceScope<R>) -> Option<String> {
    spawn_blocking(move || pick_package(&app))
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn novel_package_inspect(
    path: String,
    on_event: Channel<InspectEvent>,
) -> NovelResult<PackageSummary> {
    spawn_blocking(move || inspect_package(&path, &InspectChannelSink::new(on_event)))
        .await
        .unwrap_or_else(|error| Err(task_failure(error)))
}

#[tauri::command]
pub async fn novel_package_import<R: Runtime>(
    app: WorkspaceScope<R>,
    path: String,
    meta: NovelInput,
) -> NovelResult<NovelSummary> {
    run_blocking(app, move |service, session| {
        service
            .open(session)?
            .import_package(Path::new(&path), meta)
    })
    .await
}

#[tauri::command]
pub async fn novel_package_save_pick<R: Runtime>(
    app: WorkspaceScope<R>,
    file_name: String,
) -> Option<String> {
    spawn_blocking(move || pick_export_path(&app, file_name))
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn novel_package_export<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
    path: String,
) -> NovelResult<ExportSummary> {
    run_blocking(app, move |service, session| {
        service.open(session)?.export_package(id, Path::new(&path))
    })
    .await
}

command_set!(
    novel_list,
    novel_create,
    novel_update,
    novel_delete,
    novel_cover_get,
    novel_cover_set,
    novel_cover_clear,
    novel_chapters,
    novel_chapter_add,
    novel_chapter_read,
    novel_chapter_write,
    novel_chapter_delete,
    novel_chapter_rename,
    novel_chapter_move,
    novel_paragraph_add,
    novel_paragraph_update,
    novel_search,
    novel_package_pick,
    novel_package_inspect,
    novel_package_import,
    novel_package_save_pick,
    novel_package_export,
);

#[cfg(test)]
#[path = "../../test/commands/novel.test.rs"]
mod tests;
