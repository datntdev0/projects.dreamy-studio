use crate::commands::_blocking::run_blocking_with;
use crate::commands::_blocking::task_failure;
use crate::commands::pipeline::JobRequest;
use crate::commands::pipeline::start_limited_pipeline;
use crate::commands::project::run_blocking;
use crate::features::pipeline::executor::PipelineExecutor;
use crate::features::pipeline::job::JobRegistry;
use crate::features::pipeline::jobs::encoder::KIND_ENCODER;
use crate::features::pipeline::models::PipelineEvent;
use crate::features::pipeline::models::PipelineTarget;
use crate::features::pipeline::models::TaskRequest;
use crate::features::postproduction::videoeditor::hardware::detect_hardware;
use crate::features::postproduction::videoeditor::models::EncoderAssembleRequest;
use crate::features::postproduction::videoeditor::models::EncoderExportSettings;
use crate::features::postproduction::videoeditor::models::EncoderHardware;
use crate::features::postproduction::videoeditor::models::EncoderMedia;
use crate::features::postproduction::videoeditor::models::EncoderRender;
use crate::features::postproduction::videoeditor::models::EncoderSpectrumFrameRequest;
use crate::features::postproduction::videoeditor::models::EncoderTimeline;
use crate::features::postproduction::videoeditor::models::EncoderUnit;
use crate::features::postproduction::videoeditor::models::EncoderWaveform;
use crate::features::postproduction::videoeditor::service::EncoderWorkspace;
use crate::features::postproduction::videoeditor::spectrum_preview::spectrum_frame;
use crate::features::project::service::ProjectService;
use crate::features::workspace::session::WorkspaceSession;
use crate::models::error::AppError;
use crate::models::error::AppErrorCode;
use crate::models::error::AppResult;
use crate::models::error::BaseErrorCode;
use serde_json::json;
use std::path::Path;
use std::sync::Arc;
use tauri::AppHandle;
use tauri::Manager;
use tauri::Runtime;
use tauri::ipc::Response;
use tauri_plugin_opener::OpenerExt;

fn encoder(service: &ProjectService, session: &WorkspaceSession) -> AppResult<EncoderWorkspace> {
    Ok(EncoderWorkspace::new(service.open(session)?))
}

struct DetachedSink;

impl PipelineTarget for DetachedSink {
    fn deliver(&self, _event: PipelineEvent) -> Result<(), String> {
        Ok(())
    }
}

fn encoder_of<R: Runtime>(app: &AppHandle<R>) -> AppResult<EncoderWorkspace> {
    encoder(
        &app.state::<ProjectService>(),
        &app.state::<WorkspaceSession>(),
    )
}

fn start_render<R: Runtime>(
    app: &AppHandle<R>,
    project_id: i64,
    settings: EncoderExportSettings,
) -> AppResult<EncoderRender> {
    let workspace = encoder_of(app)?;
    let render = workspace.create_render(project_id, settings, &detect_hardware())?;
    let request = JobRequest {
        kind: Some(KIND_ENCODER.to_string()),
        project_id: Some(project_id),
        params: Some(json!({ "renderId": render.id })),
        ..JobRequest::default()
    };
    let tasks = vec![TaskRequest {
        chapter_id: render.id.to_string(),
        passage: None,
        segment_id: None,
    }];
    let started = start_limited_pipeline(
        app,
        &app.state::<PipelineExecutor>(),
        &app.state::<JobRegistry>(),
        &app.state::<WorkspaceSession>(),
        request,
        tasks,
        Arc::new(DetachedSink),
    );
    match started {
        Ok(snapshot) => workspace.attach_pipeline(project_id, render.id, snapshot.id),
        Err(error) => {
            workspace.fail_render(project_id, render.id, &error.detail)?;
            Err(error.recode(BaseErrorCode::Task))
        }
    }
}

fn list_renders<R: Runtime>(app: &AppHandle<R>, project_id: i64) -> AppResult<Vec<EncoderRender>> {
    let workspace = encoder_of(app)?;
    let executor = app.state::<PipelineExecutor>();
    workspace.reconcile_renders(project_id, |id| executor.is_running(id))?;
    workspace.list_renders(project_id)
}

fn cancel_render<R: Runtime>(app: &AppHandle<R>, project_id: i64, render_id: i64) -> AppResult<()> {
    let pipeline_id = encoder_of(app)?.cancel_target(project_id, render_id)?;
    if let Some(id) = pipeline_id {
        app.state::<PipelineExecutor>().cancel_pipeline(id);
    }
    Ok(())
}

fn open_output<R: Runtime>(app: &AppHandle<R>, path: &Path, reveal: bool) -> AppResult<()> {
    let opener = app.opener();
    let opened = if reveal {
        opener.reveal_item_in_dir(path)
    } else {
        opener.open_path(path.to_string_lossy().into_owned(), None::<&str>)
    };
    opened.map_err(|error| AppError::new(AppErrorCode::Io, error.to_string()))
}

#[tauri::command]
pub async fn postproduction_encoder_get<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
) -> AppResult<Option<EncoderTimeline>> {
    run_blocking(app, move |service, session| {
        encoder(service, session)?.get(project_id)
    })
    .await
}

#[tauri::command]
pub async fn postproduction_encoder_save<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    timeline: EncoderTimeline,
) -> AppResult<()> {
    run_blocking(app, move |service, session| {
        encoder(service, session)?.save(project_id, timeline)
    })
    .await
}

#[tauri::command]
pub async fn postproduction_encoder_units<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
) -> AppResult<Vec<EncoderUnit>> {
    run_blocking(app, move |service, session| {
        encoder(service, session)?.units(project_id)
    })
    .await
}

#[tauri::command]
pub async fn postproduction_encoder_hardware<R: Runtime>(
    app: AppHandle<R>,
) -> AppResult<Vec<EncoderHardware>> {
    run_blocking_with(app, task_failure, |_| Ok(detect_hardware())).await
}

#[tauri::command]
pub async fn postproduction_encoder_media<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
) -> AppResult<Vec<EncoderMedia>> {
    run_blocking(app, move |service, session| {
        encoder(service, session)?.media(project_id)
    })
    .await
}

#[tauri::command]
pub async fn postproduction_encoder_media_import<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    paths: Vec<String>,
) -> AppResult<Vec<EncoderMedia>> {
    run_blocking(app, move |service, session| {
        encoder(service, session)?.media_import(project_id, &paths)
    })
    .await
}

#[tauri::command]
pub async fn postproduction_encoder_media_prepare<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    media_id: String,
) -> AppResult<EncoderMedia> {
    run_blocking(app, move |service, session| {
        encoder(service, session)?.media_prepare(project_id, &media_id)
    })
    .await
}

#[tauri::command]
pub async fn postproduction_encoder_waveform<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    media_id: String,
) -> AppResult<EncoderWaveform> {
    run_blocking(app, move |service, session| {
        encoder(service, session)?.media_waveform(project_id, &media_id)
    })
    .await
}

#[tauri::command]
pub async fn postproduction_encoder_spectrum_frame<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    request: EncoderSpectrumFrameRequest,
) -> AppResult<Response> {
    let bytes = run_blocking(app, move |service, session| {
        spectrum_frame(&encoder(service, session)?, project_id, request)
    })
    .await?;
    Ok(Response::new(bytes))
}

#[tauri::command]
pub async fn postproduction_encoder_assemble<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    request: EncoderAssembleRequest,
) -> AppResult<EncoderTimeline> {
    run_blocking(app, move |service, session| {
        encoder(service, session)?.assemble(project_id, &request)
    })
    .await
}

#[tauri::command]
pub async fn postproduction_encoder_renders<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
) -> AppResult<Vec<EncoderRender>> {
    run_blocking_with(app, task_failure, move |app| list_renders(app, project_id)).await
}

#[tauri::command]
pub async fn postproduction_encoder_render<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    settings: EncoderExportSettings,
) -> AppResult<EncoderRender> {
    run_blocking_with(app, task_failure, move |app| {
        start_render(app, project_id, settings)
    })
    .await
}

#[tauri::command]
pub async fn postproduction_encoder_render_cancel<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    render_id: i64,
) -> AppResult<()> {
    run_blocking_with(app, task_failure, move |app| {
        cancel_render(app, project_id, render_id)
    })
    .await
}

#[tauri::command]
pub async fn postproduction_encoder_render_open<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    render_id: i64,
    reveal: bool,
) -> AppResult<()> {
    let path = run_blocking(app.clone(), move |service, session| {
        encoder(service, session)?.render_output(project_id, render_id)
    })
    .await?;
    open_output(&app, &path, reveal)
}

command_set!(
    postproduction_encoder_get,
    postproduction_encoder_save,
    postproduction_encoder_units,
    postproduction_encoder_hardware,
    postproduction_encoder_media,
    postproduction_encoder_media_import,
    postproduction_encoder_media_prepare,
    postproduction_encoder_waveform,
    postproduction_encoder_spectrum_frame,
    postproduction_encoder_assemble,
    postproduction_encoder_renders,
    postproduction_encoder_render,
    postproduction_encoder_render_cancel,
    postproduction_encoder_render_open,
);
