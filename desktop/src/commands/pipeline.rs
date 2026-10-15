use crate::commands::_blocking::run_blocking_with;
use crate::commands::_blocking::task_failure;
use crate::commands::_scope::WorkspaceScope;
use crate::features::pipeline::executor::PipelineExecutor;
use crate::features::pipeline::executor::PipelineLimits;
use crate::features::pipeline::job::JobRegistry;
use crate::features::pipeline::jobs::translation::KIND_TRANSLATION;
use crate::features::pipeline::models::JobOwner;
use crate::features::pipeline::models::PipelineError;
use crate::features::pipeline::models::PipelineErrorCode;
use crate::features::pipeline::models::PipelineEvent;
use crate::features::pipeline::models::PipelineLogEntry;
use crate::features::pipeline::models::PipelineResult;
use crate::features::pipeline::models::PipelineSnapshot;
use crate::features::pipeline::models::PipelineTarget;
use crate::features::pipeline::models::TaskRequest;
use crate::features::pipeline::repository::PipelineRepository;
use crate::features::settings::service::SettingsService;
use crate::features::workspace::inspector::WORKSPACE_DB_FILE;
use crate::features::workspace::session::WorkspaceSession;
use crate::infra::storage::database::Database;
use serde_json::Map;
use serde_json::Value;
use std::path::Path;
use std::sync::Arc;
use tauri::Manager;
use tauri::Runtime;
use tauri::ipc::Channel;

impl PipelineTarget for Channel<PipelineEvent> {
    fn deliver(&self, event: PipelineEvent) -> Result<(), String> {
        self.send(event).map_err(|error| error.to_string())
    }
}

#[derive(Debug, Clone, Default)]
pub struct JobRequest {
    pub kind: Option<String>,
    pub novel_id: Option<i64>,
    pub project_id: Option<i64>,
    pub target: Option<String>,
    pub lang: Option<String>,
    pub params: Option<Value>,
}

pub fn job_params(
    target: Option<String>,
    lang: Option<String>,
    params: Option<Value>,
) -> PipelineResult<Value> {
    let mut merged = match params {
        None | Some(Value::Null) => Map::new(),
        Some(Value::Object(map)) => map,
        Some(_) => return Err(PipelineError::invalid("params must be an object")),
    };
    for (key, value) in [("target", target), ("lang", lang)] {
        if let Some(value) = value {
            merged.entry(key).or_insert(Value::String(value));
        }
    }
    Ok(Value::Object(merged))
}

pub fn start_pipeline(
    executor: &PipelineExecutor,
    registry: &JobRegistry,
    session: &WorkspaceSession,
    request: JobRequest,
    tasks: Vec<TaskRequest>,
    sink: Arc<dyn PipelineTarget>,
) -> PipelineResult<PipelineSnapshot> {
    let JobRequest {
        kind,
        novel_id,
        project_id,
        target,
        lang,
        params,
    } = request;
    let owner = JobOwner::of(novel_id, project_id)?;
    let params = job_params(target, lang, params)?;
    let kind = kind.as_deref().unwrap_or(KIND_TRANSLATION);
    let job = registry.create(kind, session, owner, &params)?;
    executor.start(job, tasks, sink)
}

pub fn start_limited_pipeline<R: Runtime>(
    app: &WorkspaceScope<R>,
    executor: &PipelineExecutor,
    registry: &JobRegistry,
    session: &WorkspaceSession,
    request: JobRequest,
    tasks: Vec<TaskRequest>,
    sink: Arc<dyn PipelineTarget>,
) -> PipelineResult<PipelineSnapshot> {
    executor.set_limits(PipelineLimits::from(
        app.state::<SettingsService>().general().pipelines,
    ));
    start_pipeline(executor, registry, session, request, tasks, sink)
}

pub fn cancel_pipeline(
    executor: &PipelineExecutor,
    session: &WorkspaceSession,
    pipeline_id: Option<i64>,
) -> bool {
    let Some(workspace) = session.current() else {
        return false;
    };
    let dir = Path::new(&workspace.path);
    match pipeline_id {
        Some(id) => executor.cancel_pipeline(dir, id),
        None => executor.cancel_workspace(dir),
    }
}

fn workspace_db(session: &WorkspaceSession) -> PipelineResult<std::path::PathBuf> {
    let workspace = session.current().ok_or_else(|| {
        PipelineError::new(PipelineErrorCode::NoWorkspace, "no workspace is open")
    })?;
    Ok(Path::new(&workspace.path).join(WORKSPACE_DB_FILE))
}

pub fn list_history(
    session: &WorkspaceSession,
    owner: Option<JobOwner>,
    limit: Option<i64>,
) -> PipelineResult<Vec<PipelineSnapshot>> {
    let limit = limit.unwrap_or(20).clamp(1, 100);
    let database = Database::open_read_only(&workspace_db(session)?)?;
    Ok(PipelineRepository::new(database.connection()).list_history(owner, limit)?)
}

pub fn list_logs(
    session: &WorkspaceSession,
    pipeline_id: i64,
    after: Option<i64>,
    limit: Option<i64>,
) -> PipelineResult<Vec<PipelineLogEntry>> {
    let limit = limit.unwrap_or(500).clamp(1, 2000);
    let database = Database::open_read_only(&workspace_db(session)?)?;
    Ok(PipelineRepository::new(database.connection()).list_logs(
        pipeline_id,
        after.unwrap_or(0),
        limit,
    )?)
}

pub fn clear_history(session: &WorkspaceSession) -> PipelineResult<usize> {
    let database = Database::open_read_write(&workspace_db(session)?)?;
    Ok(PipelineRepository::new(database.connection()).clear_history()?)
}

async fn run_blocking<R: Runtime, T, F>(app: WorkspaceScope<R>, job: F) -> PipelineResult<T>
where
    T: Send + 'static,
    F: FnOnce(&PipelineExecutor, &JobRegistry, &WorkspaceSession) -> PipelineResult<T>
        + Send
        + 'static,
{
    run_blocking_with(app, task_failure, move |app| {
        let executor = app.state::<PipelineExecutor>();
        let registry = app.state::<JobRegistry>();
        job(&executor, &registry, app.session())
    })
    .await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn pipeline_start<R: Runtime>(
    app: WorkspaceScope<R>,
    kind: Option<String>,
    novel_id: Option<i64>,
    project_id: Option<i64>,
    target: Option<String>,
    lang: Option<String>,
    params: Option<Value>,
    tasks: Vec<TaskRequest>,
    on_event: Channel<PipelineEvent>,
) -> PipelineResult<PipelineSnapshot> {
    run_blocking(app.clone(), move |executor, registry, session| {
        start_limited_pipeline(
            &app,
            executor,
            registry,
            session,
            JobRequest {
                kind,
                novel_id,
                project_id,
                target,
                lang,
                params,
            },
            tasks,
            Arc::new(on_event),
        )
    })
    .await
}

#[tauri::command]
pub fn pipeline_cancel<R: Runtime>(app: WorkspaceScope<R>, pipeline_id: Option<i64>) -> bool {
    cancel_pipeline(&app.state::<PipelineExecutor>(), app.session(), pipeline_id)
}

#[tauri::command]
pub async fn pipeline_history_list<R: Runtime>(
    app: WorkspaceScope<R>,
    novel_id: Option<i64>,
    project_id: Option<i64>,
    limit: Option<i64>,
) -> PipelineResult<Vec<PipelineSnapshot>> {
    run_blocking(app, move |_, _, session| {
        list_history(session, JobOwner::filter(novel_id, project_id)?, limit)
    })
    .await
}

#[tauri::command]
pub async fn pipeline_log_list<R: Runtime>(
    app: WorkspaceScope<R>,
    pipeline_id: i64,
    after: Option<i64>,
    limit: Option<i64>,
) -> PipelineResult<Vec<PipelineLogEntry>> {
    run_blocking(app, move |_, _, session| {
        list_logs(session, pipeline_id, after, limit)
    })
    .await
}

#[tauri::command]
pub async fn pipeline_history_clear<R: Runtime>(app: WorkspaceScope<R>) -> PipelineResult<usize> {
    run_blocking(app, move |_, _, session| clear_history(session)).await
}

command_set!(
    pipeline_start,
    pipeline_cancel,
    pipeline_history_list,
    pipeline_log_list,
    pipeline_history_clear,
);

#[cfg(test)]
#[path = "../../test/commands/pipeline.test.rs"]
mod tests;
