use crate::commands::_blocking::run_blocking_with;
use crate::commands::_blocking::task_failure;
use crate::commands::_scope::WorkspaceScope;
use crate::commands::pipeline::JobRequest;
use crate::commands::pipeline::start_limited_pipeline;
use crate::commands::project::run_blocking;
use crate::features::pipeline::executor::PipelineExecutor;
use crate::features::pipeline::job::JobRegistry;
use crate::features::pipeline::jobs::exporter::KIND_EXPORTER;
use crate::features::pipeline::models::PipelineEvent;
use crate::features::pipeline::models::PipelineTarget;
use crate::features::pipeline::models::TaskRequest;
use crate::features::postproduction::exporter::hardware::detect_hardware;
use crate::features::postproduction::exporter::models::ExportSettings;
use crate::features::postproduction::exporter::models::ExporterAssembleRequest;
use crate::features::postproduction::exporter::models::ExporterEpisode;
use crate::features::postproduction::exporter::models::ExporterEpisodeBook;
use crate::features::postproduction::exporter::models::ExporterEpisodePlan;
use crate::features::postproduction::exporter::models::ExporterHardware;
use crate::features::postproduction::exporter::models::ExporterMedia;
use crate::features::postproduction::exporter::models::ExporterRender;
use crate::features::postproduction::exporter::models::ExporterSpectrum;
use crate::features::postproduction::exporter::models::ExporterTimeline;
use crate::features::postproduction::exporter::models::ExporterUnit;
use crate::features::postproduction::exporter::models::ExporterWaveform;
use crate::features::postproduction::exporter::service::ExporterWorkspace;
use crate::features::project::service::ProjectService;
use crate::features::workspace::session::WorkspaceSession;
use crate::models::error::AppError;
use crate::models::error::AppErrorCode;
use crate::models::error::AppResult;
use crate::models::error::BaseErrorCode;
use serde_json::json;
use std::path::Path;
use std::sync::Arc;
use tauri::Manager;
use tauri::Runtime;
use tauri::ipc::Channel;
use tauri_plugin_opener::OpenerExt;

fn exporter(service: &ProjectService, session: &WorkspaceSession) -> AppResult<ExporterWorkspace> {
    Ok(ExporterWorkspace::new(service.open(session)?))
}

fn exporter_of<R: Runtime>(app: &WorkspaceScope<R>) -> AppResult<ExporterWorkspace> {
    exporter(&app.state::<ProjectService>(), app.session())
}

fn start_render<R: Runtime>(
    app: &WorkspaceScope<R>,
    project_id: i64,
    settings: ExportSettings,
    sink: Arc<dyn PipelineTarget>,
) -> AppResult<ExporterRender> {
    let workspace = exporter_of(app)?;
    let render = workspace.create_render(project_id, settings, &detect_hardware())?;
    let request = JobRequest {
        kind: Some(KIND_EXPORTER.to_string()),
        project_id: Some(project_id),
        params: Some(json!({ "renderId": render.id })),
        ..JobRequest::default()
    };
    let tasks = vec![TaskRequest {
        chapter_id: render.id.to_string(),
        passage: None,
        segment_id: None,
        label: render.file_name.clone(),
        subtasks: Vec::new(),
    }];
    let started = start_limited_pipeline(
        app,
        &app.state::<PipelineExecutor>(),
        &app.state::<JobRegistry>(),
        app.session(),
        request,
        tasks,
        sink,
    );
    match started {
        Ok(snapshot) => workspace.attach_pipeline(project_id, render.id, snapshot.id),
        Err(error) => {
            workspace.fail_render(project_id, render.id, &error.detail)?;
            Err(error.recode(BaseErrorCode::Task))
        }
    }
}

fn list_renders<R: Runtime>(
    app: &WorkspaceScope<R>,
    project_id: i64,
) -> AppResult<Vec<ExporterRender>> {
    reconciled_exporter(app, project_id)?.list_renders(project_id)
}

fn cleanup_output<R: Runtime>(app: &WorkspaceScope<R>, project_id: i64) -> AppResult<()> {
    reconciled_exporter(app, project_id)?.cleanup_output(project_id)
}

fn reconciled_exporter<R: Runtime>(
    app: &WorkspaceScope<R>,
    project_id: i64,
) -> AppResult<ExporterWorkspace> {
    let workspace = exporter_of(app)?;
    let executor = app.state::<PipelineExecutor>();
    workspace.reconcile_renders(project_id, |id| executor.is_running(workspace.dir(), id))?;
    Ok(workspace)
}

fn cancel_render<R: Runtime>(
    app: &WorkspaceScope<R>,
    project_id: i64,
    render_id: i64,
) -> AppResult<()> {
    let workspace = exporter_of(app)?;
    if let Some(id) = workspace.cancel_target(project_id, render_id)? {
        app.state::<PipelineExecutor>()
            .cancel_pipeline(workspace.dir(), id);
    }
    Ok(())
}

fn open_output<R: Runtime>(app: &WorkspaceScope<R>, path: &Path, reveal: bool) -> AppResult<()> {
    let opener = app.opener();
    let opened = if reveal {
        opener.reveal_item_in_dir(path)
    } else {
        opener.open_path(path.to_string_lossy().into_owned(), None::<&str>)
    };
    opened.map_err(|error| AppError::new(AppErrorCode::Io, error.to_string()))
}

#[tauri::command]
pub async fn postproduction_exporter_get<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
    episode_id: Option<String>,
) -> AppResult<Option<ExporterTimeline>> {
    run_blocking(app, move |service, session| {
        exporter(service, session)?.get(project_id, episode_id.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn postproduction_exporter_save<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
    timeline: ExporterTimeline,
    episode_id: Option<String>,
) -> AppResult<()> {
    run_blocking(app, move |service, session| {
        exporter(service, session)?.save(project_id, episode_id.as_deref(), timeline)
    })
    .await
}

#[tauri::command]
pub async fn postproduction_exporter_episodes<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
) -> AppResult<ExporterEpisodeBook> {
    run_blocking(app, move |service, session| {
        exporter(service, session)?.episodes(project_id)
    })
    .await
}

#[tauri::command]
pub async fn postproduction_exporter_episodes_save<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
    plan: ExporterEpisodePlan,
    episodes: Vec<ExporterEpisode>,
) -> AppResult<ExporterEpisodeBook> {
    run_blocking(app, move |service, session| {
        exporter(service, session)?.save_episodes(project_id, plan, episodes)
    })
    .await
}

#[tauri::command]
pub async fn postproduction_exporter_units<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
) -> AppResult<Vec<ExporterUnit>> {
    run_blocking(app, move |service, session| {
        exporter(service, session)?.units(project_id)
    })
    .await
}

#[tauri::command]
pub async fn postproduction_exporter_hardware<R: Runtime>(
    app: WorkspaceScope<R>,
) -> AppResult<Vec<ExporterHardware>> {
    run_blocking_with(app, task_failure, |_| Ok(detect_hardware())).await
}

#[tauri::command]
pub async fn postproduction_exporter_media<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
) -> AppResult<Vec<ExporterMedia>> {
    run_blocking(app, move |service, session| {
        exporter(service, session)?.media(project_id)
    })
    .await
}

#[tauri::command]
pub async fn postproduction_exporter_media_import<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
    paths: Vec<String>,
) -> AppResult<Vec<ExporterMedia>> {
    run_blocking(app, move |service, session| {
        exporter(service, session)?.media_import(project_id, &paths)
    })
    .await
}

#[tauri::command]
pub async fn postproduction_exporter_media_prepare<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
    media_id: String,
) -> AppResult<ExporterMedia> {
    run_blocking(app, move |service, session| {
        exporter(service, session)?.media_prepare(project_id, &media_id)
    })
    .await
}

#[tauri::command]
pub async fn postproduction_exporter_waveform<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
    media_id: String,
) -> AppResult<ExporterWaveform> {
    run_blocking(app, move |service, session| {
        exporter(service, session)?.media_waveform(project_id, &media_id)
    })
    .await
}

#[tauri::command]
pub async fn postproduction_exporter_spectrum<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
    media_id: String,
) -> AppResult<ExporterSpectrum> {
    run_blocking(app, move |service, session| {
        exporter(service, session)?.media_spectrum(project_id, &media_id)
    })
    .await
}

#[tauri::command]
pub async fn postproduction_exporter_assemble<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
    request: ExporterAssembleRequest,
    episode_id: Option<String>,
) -> AppResult<ExporterTimeline> {
    run_blocking(app, move |service, session| {
        exporter(service, session)?.assemble(project_id, episode_id.as_deref(), &request)
    })
    .await
}

#[tauri::command]
pub async fn postproduction_exporter_renders<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
) -> AppResult<Vec<ExporterRender>> {
    run_blocking_with(app, task_failure, move |app| list_renders(app, project_id)).await
}

#[tauri::command]
pub async fn postproduction_exporter_render<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
    settings: ExportSettings,
    on_event: Channel<PipelineEvent>,
) -> AppResult<ExporterRender> {
    run_blocking_with(app, task_failure, move |app| {
        start_render(app, project_id, settings, Arc::new(on_event))
    })
    .await
}

#[tauri::command]
pub async fn postproduction_exporter_render_cancel<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
    render_id: i64,
) -> AppResult<()> {
    run_blocking_with(app, task_failure, move |app| {
        cancel_render(app, project_id, render_id)
    })
    .await
}

#[tauri::command]
pub async fn postproduction_exporter_render_open<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
    render_id: i64,
    reveal: bool,
) -> AppResult<()> {
    let path = run_blocking(app.clone(), move |service, session| {
        exporter(service, session)?.render_output(project_id, render_id)
    })
    .await?;
    open_output(&app, &path, reveal)
}

#[tauri::command]
pub async fn postproduction_exporter_cleanup<R: Runtime>(
    app: WorkspaceScope<R>,
    project_id: i64,
) -> AppResult<()> {
    run_blocking_with(app, task_failure, move |app| {
        cleanup_output(app, project_id)
    })
    .await
}

command_set!(
    postproduction_exporter_get,
    postproduction_exporter_save,
    postproduction_exporter_episodes,
    postproduction_exporter_episodes_save,
    postproduction_exporter_units,
    postproduction_exporter_hardware,
    postproduction_exporter_media,
    postproduction_exporter_media_import,
    postproduction_exporter_media_prepare,
    postproduction_exporter_waveform,
    postproduction_exporter_spectrum,
    postproduction_exporter_assemble,
    postproduction_exporter_renders,
    postproduction_exporter_render,
    postproduction_exporter_render_cancel,
    postproduction_exporter_render_open,
    postproduction_exporter_cleanup,
);
