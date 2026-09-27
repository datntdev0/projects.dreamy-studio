use crate::commands::blocking::run_blocking_with;
use crate::commands::blocking::task_failure;
use crate::commands::project::run_blocking;
use crate::features::backend::models::SynthesisRequest;
use crate::features::backend::models::SynthesizedAudio;
use crate::features::backend::service::BackendService;
use crate::features::backend::service::Synthesizer;
use crate::features::library::service::LibraryService;
use crate::features::production::audiobook::models::AudioRecord;
use crate::features::production::audiobook::models::Audiobook;
use crate::features::production::audiobook::models::AudiobookConfig;
use crate::features::production::audiobook::models::MixSettings;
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

pub fn get_audiobook(
    service: &ProjectService,
    session: &WorkspaceSession,
    project_id: i64,
) -> AppResult<Option<Audiobook>> {
    audiobook(service, session)?.get(project_id)
}

pub fn get_unit(
    service: &ProjectService,
    session: &WorkspaceSession,
    project_id: i64,
    unit_id: &str,
) -> AppResult<UnitAudio> {
    audiobook(service, session)?.unit_get(project_id, unit_id)
}

pub fn save_config(
    service: &ProjectService,
    session: &WorkspaceSession,
    project_id: i64,
    config: AudiobookConfig,
) -> AppResult<()> {
    audiobook(service, session)?.config_save(project_id, config)
}

pub fn save_mix(
    service: &ProjectService,
    session: &WorkspaceSession,
    project_id: i64,
    mix: MixSettings,
) -> AppResult<MixSettings> {
    audiobook(service, session)?.mix_save(project_id, mix)
}

pub fn segment_audio(
    service: &ProjectService,
    session: &WorkspaceSession,
    project_id: i64,
    segment: (&str, &str),
) -> AppResult<Vec<u8>> {
    let (unit_id, block_id) = segment;
    audiobook(service, session)?.segment_audio(project_id, unit_id, block_id)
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

async fn run_voiced<R: Runtime, T, F>(app: AppHandle<R>, job: F) -> AppResult<T>
where
    T: Send + 'static,
    F: FnOnce(&ProjectService, &WorkspaceSession, VoiceContext<'_>) -> AppResult<T>
        + Send
        + 'static,
{
    run_blocking_with(app, task_failure, move |app| {
        let service = app.state::<ProjectService>();
        let session = app.state::<WorkspaceSession>();
        let library = app.state::<LibraryService>();
        let context = VoiceContext {
            library: &library,
            synthesizer: Arc::new(AppSynthesizer::new(app.clone())),
        };
        job(&service, &session, context)
    })
    .await
}

#[tauri::command]
pub async fn audiobook_get<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
) -> AppResult<Option<Audiobook>> {
    run_blocking(app, move |service, session| {
        get_audiobook(service, session, project_id)
    })
    .await
}

#[tauri::command]
pub async fn audiobook_unit_get<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    unit_id: String,
) -> AppResult<UnitAudio> {
    run_blocking(app, move |service, session| {
        get_unit(service, session, project_id, &unit_id)
    })
    .await
}

#[tauri::command]
pub async fn audiobook_config_save<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    config: AudiobookConfig,
) -> AppResult<()> {
    run_blocking(app, move |service, session| {
        save_config(service, session, project_id, config)
    })
    .await
}

#[tauri::command]
pub async fn audiobook_mix_save<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    mix: MixSettings,
) -> AppResult<MixSettings> {
    run_blocking(app, move |service, session| {
        save_mix(service, session, project_id, mix)
    })
    .await
}

#[tauri::command]
pub async fn audiobook_segment_generate<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    unit_id: String,
    block_id: String,
    request: SegmentRequest,
) -> AppResult<AudioRecord> {
    run_voiced(app, move |service, session, context| {
        let segment = (unit_id.as_str(), block_id.as_str());
        generate_segment(service, session, context, project_id, segment, &request)
    })
    .await
}

#[tauri::command]
pub async fn audiobook_segment_audio<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    unit_id: String,
    block_id: String,
) -> AppResult<Response> {
    let bytes = run_blocking(app, move |service, session| {
        segment_audio(service, session, project_id, (&unit_id, &block_id))
    })
    .await?;
    Ok(Response::new(bytes))
}

#[tauri::command]
pub async fn audiobook_voice_preview<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    voice_id: i64,
    speed: f64,
    text: String,
) -> AppResult<Response> {
    let bytes = run_voiced(app, move |service, session, context| {
        preview_voice(
            service, session, context, project_id, voice_id, speed, &text,
        )
    })
    .await?;
    Ok(Response::new(bytes))
}

command_set!(
    audiobook_get,
    audiobook_unit_get,
    audiobook_config_save,
    audiobook_mix_save,
    audiobook_segment_generate,
    audiobook_segment_audio,
    audiobook_voice_preview,
);
