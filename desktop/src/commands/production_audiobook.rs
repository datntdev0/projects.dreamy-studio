use crate::commands::_blocking::run_blocking_with;
use crate::commands::_blocking::task_failure;
use crate::commands::_scope::WorkspaceScope;
use crate::commands::project::run_blocking;
use crate::features::backend::models::SynthesisRequest;
use crate::features::backend::models::SynthesizedAudio;
use crate::features::backend::service::BackendService;
use crate::features::backend::service::Synthesizer;
use crate::features::library::service::LibraryService;
use crate::features::production::audiobook::models::AudioRecord;
use crate::features::production::audiobook::models::Audiobook;
use crate::features::production::audiobook::models::AudiobookConfig;
use crate::features::production::audiobook::models::SegmentRequest;
use crate::features::production::audiobook::models::UnitAudio;
use crate::features::production::audiobook::service::AudiobookWorkspace;
use crate::features::production::audiobook::voice::LibrarySpeaker;
use crate::features::production::audiobook::voice::voice_error;
use crate::features::project::service::ProjectService;
use crate::features::workspace::session::WorkspaceSession;
use crate::infra::backend_client::ClientError;
use crate::models::error::AppResult;
use std::sync::Arc;
use tauri::AppHandle;
use tauri::Manager;
use tauri::Runtime;
use tauri::ipc::Response;

pub struct AppSynthesizer<R: Runtime> {
    app: AppHandle<R>,
}

impl<R: Runtime> AppSynthesizer<R> {
    pub fn new(app: AppHandle<R>) -> Self {
        Self { app }
    }
}

impl<R: Runtime> Synthesizer for AppSynthesizer<R> {
    fn synthesize(&self, request: &SynthesisRequest) -> Result<SynthesizedAudio, ClientError> {
        self.app.state::<BackendService>().synthesize(request)
    }
}

pub struct VoiceContext<'a> {
    pub library: &'a LibraryService,
    pub synthesizer: Arc<dyn Synthesizer>,
}

fn audiobook(
    service: &ProjectService,
    session: &WorkspaceSession,
) -> AppResult<AudiobookWorkspace> {
    Ok(AudiobookWorkspace::new(service.open(session)?))
}

fn speaker(context: VoiceContext<'_>, session: &WorkspaceSession) -> AppResult<LibrarySpeaker> {
    let library = context.library.open(session).map_err(voice_error)?;
    Ok(LibrarySpeaker::new(library, context.synthesizer))
}

pub fn generate_segment(
    service: &ProjectService,
    session: &WorkspaceSession,
    context: VoiceContext<'_>,
    project_id: i64,
    segment: (&str, &str),
    request: &SegmentRequest,
) -> AppResult<AudioRecord> {
    let (unit_id, block_id) = segment;
    let workspace = audiobook(service, session)?;
    let voice = speaker(context, session)?;
    workspace.generate(project_id, unit_id, block_id, request, &voice)
}

pub fn preview_voice(
    service: &ProjectService,
    session: &WorkspaceSession,
    context: VoiceContext<'_>,
    project_id: i64,
    voice_id: i64,
    speed: f64,
    text: &str,
) -> AppResult<Vec<u8>> {
    let workspace = audiobook(service, session)?;
    let voice = speaker(context, session)?;
    workspace.preview(project_id, voice_id, speed, text, &voice)
}

async fn run_voiced<R: Runtime, T, F>(app: WorkspaceScope<R>, job: F) -> AppResult<T>
where
    T: Send + 'static,
    F: FnOnce(&ProjectService, &WorkspaceSession, VoiceContext<'_>) -> AppResult<T>
        + Send
        + 'static,
{
    run_blocking_with(app, task_failure, move |app| {
        let service = app.state::<ProjectService>();
        let library = app.state::<LibraryService>();
        let context = VoiceContext {
            library: &library,
            synthesizer: Arc::new(AppSynthesizer::new(app.app_handle().clone())),
        };
        job(&service, app.session(), context)
    })
    .await
}

#[tauri::command]
pub async fn production_audiobook_get<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
) -> AppResult<Option<Audiobook>> {
    run_blocking(app, move |service, session| {
        audiobook(service, session)?.get(project_id)
    })
    .await
}

#[tauri::command]
pub async fn production_audiobook_delete<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
) -> AppResult<()> {
    run_blocking(app, move |service, session| {
        audiobook(service, session)?.delete(project_id)
    })
    .await
}

#[tauri::command]
pub async fn production_audiobook_unit_get<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
    unit_id: String,
) -> AppResult<UnitAudio> {
    run_blocking(app, move |service, session| {
        audiobook(service, session)?.unit_get(project_id, &unit_id)
    })
    .await
}

#[tauri::command]
pub async fn production_audiobook_config_save<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
    config: AudiobookConfig,
) -> AppResult<()> {
    run_blocking(app, move |service, session| {
        audiobook(service, session)?.config_save(project_id, config)
    })
    .await
}

#[tauri::command]
pub async fn production_audiobook_segment_generate<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
    unit_id: String,
    block_id: String,
    request: SegmentRequest,
) -> AppResult<AudioRecord> {
    run_voiced(app, move |service, session, context| {
        generate_segment(
            service,
            session,
            context,
            project_id,
            (unit_id.as_str(), block_id.as_str()),
            &request,
        )
    })
    .await
}

#[tauri::command]
pub async fn production_audiobook_segment_audio<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
    unit_id: String,
    block_id: String,
) -> AppResult<Response> {
    run_blocking(app, move |service, session| {
        audiobook(service, session)?.segment_audio(project_id, &unit_id, &block_id)
    })
    .await
    .map(Response::new)
}

#[tauri::command]
pub async fn production_audiobook_voice_preview<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
    voice_id: i64,
    speed: f64,
    text: String,
) -> AppResult<Response> {
    run_voiced(app, move |service, session, context| {
        preview_voice(
            service, session, context, project_id, voice_id, speed, &text,
        )
    })
    .await
    .map(Response::new)
}

command_set!(
    production_audiobook_get,
    production_audiobook_delete,
    production_audiobook_unit_get,
    production_audiobook_config_save,
    production_audiobook_segment_generate,
    production_audiobook_segment_audio,
    production_audiobook_voice_preview,
);

#[cfg(test)]
#[path = "../../test/commands/production_audiobook.test.rs"]
mod tests;
