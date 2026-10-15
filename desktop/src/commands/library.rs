use crate::commands::_blocking::run_blocking_with;
use crate::commands::_blocking::task_failure;
use crate::commands::_scope::WorkspaceScope;
use crate::commands::workspace::picked_path;
use crate::features::backend::service::BackendService;
use crate::features::library::models::AssetCheck;
use crate::features::library::models::AssetPatch;
use crate::features::library::models::AssetUploadInput;
use crate::features::library::models::CollectionInput;
use crate::features::library::models::CollectionPatch;
use crate::features::library::models::LibraryCollection;
use crate::features::library::models::LibraryImage;
use crate::features::library::models::LibraryPrompt;
use crate::features::library::models::LibraryPronunciation;
use crate::features::library::models::LibraryResult;
use crate::features::library::models::LibrarySound;
use crate::features::library::models::LibrarySummary;
use crate::features::library::models::LibraryTag;
use crate::features::library::models::LibraryVideo;
use crate::features::library::models::LibraryVoice;
use crate::features::library::models::PromptCreateInput;
use crate::features::library::models::PromptPatch;
use crate::features::library::models::PronunciationInput;
use crate::features::library::models::PronunciationPatch;
use crate::features::library::models::VoiceInput;
use crate::features::library::models::VoicePatch;
use crate::features::library::service::LibraryService;
use crate::features::library::voices;
use crate::features::workspace::session::WorkspaceSession;
use crate::models::media::image::IMAGE_EXTENSIONS;
use crate::models::media::sound::SOUND_EXTENSIONS;
use crate::models::media::video::VIDEO_EXTENSIONS;
use tauri::AppHandle;
use tauri::Manager;
use tauri::Runtime;
use tauri::async_runtime::spawn_blocking;
use tauri::ipc::Response;
use tauri_plugin_dialog::DialogExt;

const IMAGE_PICKER_LABEL: &str = "Images";
const SOUND_PICKER_LABEL: &str = "Sounds";
const VIDEO_PICKER_LABEL: &str = "Videos";

fn pick_files<R: Runtime>(app: &AppHandle<R>, label: &str, extensions: &[&str]) -> Vec<String> {
    app.dialog()
        .file()
        .add_filter(label, extensions)
        .blocking_pick_files()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|picked| picked_path(Some(picked)))
        .collect()
}

pub fn preview_voice(
    library: &LibraryService,
    session: &WorkspaceSession,
    backend: &BackendService,
    id: i64,
) -> LibraryResult<Vec<u8>> {
    let workspace = library.open(session)?;
    let (voice, reference) = workspace.voice_for_synthesis(id)?;
    if let Some(bytes) = workspace.voice_cached_preview(&voice) {
        return Ok(bytes);
    }
    let audio = voices::synthesize(backend, &voice, reference.as_deref(), &voice.sample_text)?;
    workspace.voice_store_preview(&voice, &audio.bytes)?;
    Ok(audio.bytes)
}

async fn run_blocking<R: Runtime, T, F>(app: WorkspaceScope<R>, job: F) -> LibraryResult<T>
where
    T: Send + 'static,
    F: FnOnce(&LibraryService, &WorkspaceSession) -> LibraryResult<T> + Send + 'static,
{
    run_blocking_with(app, task_failure, move |app| {
        job(&app.state::<LibraryService>(), app.session())
    })
    .await
}

#[tauri::command]
pub async fn library_summary<R: Runtime>(app: WorkspaceScope<R>) -> LibraryResult<LibrarySummary> {
    run_blocking(app, |service, session| service.open(session)?.summary()).await
}

#[tauri::command]
pub async fn library_collection_list<R: Runtime>(
    app: WorkspaceScope<R>,
) -> LibraryResult<Vec<LibraryCollection>> {
    run_blocking(app, |service, session| {
        service.open(session)?.collection_list()
    })
    .await
}

#[tauri::command]
pub async fn library_collection_create<R: Runtime>(
    app: WorkspaceScope<R>,
    input: CollectionInput,
) -> LibraryResult<LibraryCollection> {
    run_blocking(app, move |service, session| {
        service.open(session)?.collection_create(input)
    })
    .await
}

#[tauri::command]
pub async fn library_collection_update<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
    patch: CollectionPatch,
) -> LibraryResult<LibraryCollection> {
    run_blocking(app, move |service, session| {
        service.open(session)?.collection_update(id, patch)
    })
    .await
}

#[tauri::command]
pub async fn library_collection_delete<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
) -> LibraryResult<i64> {
    run_blocking(app, move |service, session| {
        service.open(session)?.collection_delete(id)
    })
    .await
}

#[tauri::command]
pub async fn library_tag_list<R: Runtime>(
    app: WorkspaceScope<R>,
) -> LibraryResult<Vec<LibraryTag>> {
    run_blocking(app, |service, session| service.open(session)?.tag_list()).await
}

#[tauri::command]
pub async fn library_tag_rename<R: Runtime>(
    app: WorkspaceScope<R>,
    from: String,
    to: String,
) -> LibraryResult<LibraryTag> {
    run_blocking(app, move |service, session| {
        service.open(session)?.tag_rename(&from, &to)
    })
    .await
}

#[tauri::command]
pub async fn library_tag_merge<R: Runtime>(
    app: WorkspaceScope<R>,
    from: String,
    into: String,
) -> LibraryResult<LibraryTag> {
    run_blocking(app, move |service, session| {
        service.open(session)?.tag_merge(&from, &into)
    })
    .await
}

#[tauri::command]
pub async fn library_tag_delete<R: Runtime>(
    app: WorkspaceScope<R>,
    tag: String,
) -> LibraryResult<i64> {
    run_blocking(app, move |service, session| {
        service.open(session)?.tag_delete(&tag)
    })
    .await
}

#[tauri::command]
pub async fn library_image_pick<R: Runtime>(app: WorkspaceScope<R>) -> Vec<String> {
    spawn_blocking(move || pick_files(&app, IMAGE_PICKER_LABEL, &IMAGE_EXTENSIONS))
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn library_image_inspect<R: Runtime>(
    app: WorkspaceScope<R>,
    paths: Vec<String>,
) -> LibraryResult<Vec<AssetCheck>> {
    run_blocking(app, move |service, session| {
        service.open(session)?.image_inspect(&paths)
    })
    .await
}

#[tauri::command]
pub async fn library_image_upload<R: Runtime>(
    app: WorkspaceScope<R>,
    path: String,
    input: AssetUploadInput,
) -> LibraryResult<LibraryImage> {
    run_blocking(app, move |service, session| {
        service.open(session)?.image_upload(&path, input)
    })
    .await
}

#[tauri::command]
pub async fn library_image_list<R: Runtime>(
    app: WorkspaceScope<R>,
) -> LibraryResult<Vec<LibraryImage>> {
    run_blocking(app, |service, session| service.open(session)?.image_list()).await
}

#[tauri::command]
pub async fn library_image_update<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
    patch: AssetPatch,
) -> LibraryResult<LibraryImage> {
    run_blocking(app, move |service, session| {
        service.open(session)?.image_update(id, patch)
    })
    .await
}

#[tauri::command]
pub async fn library_image_delete<R: Runtime>(
    app: WorkspaceScope<R>,
    ids: Vec<i64>,
) -> LibraryResult<usize> {
    run_blocking(app, move |service, session| {
        service.open(session)?.image_delete(&ids)
    })
    .await
}

#[tauri::command]
pub async fn library_image_thumb<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
) -> LibraryResult<String> {
    run_blocking(app, move |service, session| {
        service.open(session)?.image_thumb(id)
    })
    .await
}

#[tauri::command]
pub async fn library_image_read<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
) -> LibraryResult<String> {
    run_blocking(app, move |service, session| {
        service.open(session)?.image_read(id)
    })
    .await
}

#[tauri::command]
pub async fn library_sound_pick<R: Runtime>(app: WorkspaceScope<R>) -> Vec<String> {
    spawn_blocking(move || pick_files(&app, SOUND_PICKER_LABEL, &SOUND_EXTENSIONS))
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn library_sound_inspect<R: Runtime>(
    app: WorkspaceScope<R>,
    paths: Vec<String>,
) -> LibraryResult<Vec<AssetCheck>> {
    run_blocking(app, move |service, session| {
        service.open(session)?.sound_inspect(&paths)
    })
    .await
}

#[tauri::command]
pub async fn library_sound_upload<R: Runtime>(
    app: WorkspaceScope<R>,
    path: String,
    input: AssetUploadInput,
) -> LibraryResult<LibrarySound> {
    run_blocking(app, move |service, session| {
        service.open(session)?.sound_upload(&path, input)
    })
    .await
}

#[tauri::command]
pub async fn library_sound_list<R: Runtime>(
    app: WorkspaceScope<R>,
) -> LibraryResult<Vec<LibrarySound>> {
    run_blocking(app, |service, session| service.open(session)?.sound_list()).await
}

#[tauri::command]
pub async fn library_sound_update<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
    patch: AssetPatch,
) -> LibraryResult<LibrarySound> {
    run_blocking(app, move |service, session| {
        service.open(session)?.sound_update(id, patch)
    })
    .await
}

#[tauri::command]
pub async fn library_sound_delete<R: Runtime>(
    app: WorkspaceScope<R>,
    ids: Vec<i64>,
) -> LibraryResult<usize> {
    run_blocking(app, move |service, session| {
        service.open(session)?.sound_delete(&ids)
    })
    .await
}

#[tauri::command]
pub async fn library_sound_peaks<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
) -> LibraryResult<String> {
    run_blocking(app, move |service, session| {
        service.open(session)?.sound_peaks(id)
    })
    .await
}

#[tauri::command]
pub async fn library_video_pick<R: Runtime>(app: WorkspaceScope<R>) -> Vec<String> {
    spawn_blocking(move || pick_files(&app, VIDEO_PICKER_LABEL, &VIDEO_EXTENSIONS))
        .await
        .unwrap_or_default()
}
#[tauri::command]
pub async fn library_video_inspect<R: Runtime>(
    app: WorkspaceScope<R>,
    paths: Vec<String>,
) -> LibraryResult<Vec<AssetCheck>> {
    run_blocking(app, move |service, session| {
        service.open(session)?.video_inspect(&paths)
    })
    .await
}
#[tauri::command]
pub async fn library_video_upload<R: Runtime>(
    app: WorkspaceScope<R>,
    path: String,
    input: AssetUploadInput,
) -> LibraryResult<LibraryVideo> {
    run_blocking(app, move |service, session| {
        service.open(session)?.video_upload(&path, input)
    })
    .await
}
#[tauri::command]
pub async fn library_video_list<R: Runtime>(
    app: WorkspaceScope<R>,
) -> LibraryResult<Vec<LibraryVideo>> {
    run_blocking(app, |service, session| service.open(session)?.video_list()).await
}
#[tauri::command]
pub async fn library_video_update<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
    patch: AssetPatch,
) -> LibraryResult<LibraryVideo> {
    run_blocking(app, move |service, session| {
        service.open(session)?.video_update(id, patch)
    })
    .await
}
#[tauri::command]
pub async fn library_video_delete<R: Runtime>(
    app: WorkspaceScope<R>,
    ids: Vec<i64>,
) -> LibraryResult<usize> {
    run_blocking(app, move |service, session| {
        service.open(session)?.video_delete(&ids)
    })
    .await
}
#[tauri::command]
pub async fn library_video_poster<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
) -> LibraryResult<Option<String>> {
    run_blocking(app, move |service, session| {
        service.open(session)?.video_poster(id)
    })
    .await
}
#[tauri::command]
pub async fn library_prompt_create<R: Runtime>(
    app: WorkspaceScope<R>,
    input: PromptCreateInput,
) -> LibraryResult<LibraryPrompt> {
    run_blocking(app, move |service, session| {
        service.open(session)?.prompt_create(input)
    })
    .await
}

#[tauri::command]
pub async fn library_prompt_list<R: Runtime>(
    app: WorkspaceScope<R>,
) -> LibraryResult<Vec<LibraryPrompt>> {
    run_blocking(app, |service, session| service.open(session)?.prompt_list()).await
}

#[tauri::command]
pub async fn library_prompt_update<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
    patch: PromptPatch,
) -> LibraryResult<LibraryPrompt> {
    run_blocking(app, move |service, session| {
        service.open(session)?.prompt_update(id, patch)
    })
    .await
}

#[tauri::command]
pub async fn library_prompt_delete<R: Runtime>(
    app: WorkspaceScope<R>,
    ids: Vec<i64>,
) -> LibraryResult<usize> {
    run_blocking(app, move |service, session| {
        service.open(session)?.prompt_delete(&ids)
    })
    .await
}

#[tauri::command]
pub async fn library_voice_list<R: Runtime>(
    app: WorkspaceScope<R>,
) -> LibraryResult<Vec<LibraryVoice>> {
    run_blocking(app, |service, session| service.open(session)?.voice_list()).await
}

#[tauri::command]
pub async fn library_voice_create<R: Runtime>(
    app: WorkspaceScope<R>,
    input: VoiceInput,
) -> LibraryResult<LibraryVoice> {
    run_blocking(app, move |service, session| {
        service.open(session)?.voice_create(input)
    })
    .await
}

#[tauri::command]
pub async fn library_voice_update<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
    patch: VoicePatch,
) -> LibraryResult<LibraryVoice> {
    run_blocking(app, move |service, session| {
        service.open(session)?.voice_update(id, patch)
    })
    .await
}

#[tauri::command]
pub async fn library_voice_delete<R: Runtime>(
    app: WorkspaceScope<R>,
    ids: Vec<i64>,
) -> LibraryResult<usize> {
    run_blocking(app, move |service, session| {
        service.open(session)?.voice_delete(&ids)
    })
    .await
}

#[tauri::command]
pub async fn library_pronunciation_list<R: Runtime>(
    app: WorkspaceScope<R>,
) -> LibraryResult<Vec<LibraryPronunciation>> {
    run_blocking(app, |service, session| {
        service.open(session)?.pronunciation_list()
    })
    .await
}

#[tauri::command]
pub async fn library_pronunciation_create<R: Runtime>(
    app: WorkspaceScope<R>,
    input: PronunciationInput,
) -> LibraryResult<LibraryPronunciation> {
    run_blocking(app, move |service, session| {
        service.open(session)?.pronunciation_create(input)
    })
    .await
}

#[tauri::command]
pub async fn library_pronunciation_update<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
    patch: PronunciationPatch,
) -> LibraryResult<LibraryPronunciation> {
    run_blocking(app, move |service, session| {
        service.open(session)?.pronunciation_update(id, patch)
    })
    .await
}

#[tauri::command]
pub async fn library_pronunciation_delete<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
) -> LibraryResult<usize> {
    run_blocking(app, move |service, session| {
        service.open(session)?.pronunciation_delete(id)
    })
    .await
}

#[tauri::command]
pub async fn library_voice_preview<R: Runtime>(
    app: WorkspaceScope<R>,
    id: i64,
) -> LibraryResult<Response> {
    run_blocking_with(app, task_failure, move |app| {
        preview_voice(
            &app.state::<LibraryService>(),
            app.session(),
            &app.state::<BackendService>(),
            id,
        )
    })
    .await
    .map(Response::new)
}

command_set!(
    library_summary,
    library_collection_list,
    library_collection_create,
    library_collection_update,
    library_collection_delete,
    library_tag_list,
    library_tag_rename,
    library_tag_merge,
    library_tag_delete,
    library_image_pick,
    library_image_inspect,
    library_image_upload,
    library_image_list,
    library_image_update,
    library_image_delete,
    library_image_thumb,
    library_image_read,
    library_sound_pick,
    library_sound_inspect,
    library_sound_upload,
    library_sound_list,
    library_sound_update,
    library_sound_delete,
    library_sound_peaks,
    library_video_pick,
    library_video_inspect,
    library_video_upload,
    library_video_list,
    library_video_update,
    library_video_delete,
    library_video_poster,
    library_prompt_create,
    library_prompt_list,
    library_prompt_update,
    library_prompt_delete,
    library_voice_list,
    library_voice_create,
    library_voice_update,
    library_voice_delete,
    library_voice_preview,
    library_pronunciation_list,
    library_pronunciation_create,
    library_pronunciation_update,
    library_pronunciation_delete,
);

#[cfg(test)]
#[path = "../../test/commands/library.test.rs"]
mod tests;
