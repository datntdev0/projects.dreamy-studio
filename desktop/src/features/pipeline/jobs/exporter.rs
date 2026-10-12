use crate::features::pipeline::job::JobFactory;
use crate::features::pipeline::job::PipelineJob;
use crate::features::pipeline::job::TaskOutcome;
use crate::features::pipeline::jobs::audio::pipeline_error;
use crate::features::pipeline::log::TaskLog;
use crate::features::pipeline::models::JobOwner;
use crate::features::pipeline::models::PipelineError;
use crate::features::pipeline::models::PipelineResult;
use crate::features::pipeline::models::PipelineSchedule;
use crate::features::pipeline::models::PipelineTask;
use crate::features::pipeline::models::SubtaskRequest;
use crate::features::pipeline::models::TaskRequest;
use crate::features::pipeline::subtask::Subtasks;
use crate::features::postproduction::exporter::export_render::ExportContext;
use crate::features::postproduction::exporter::export_render::ExportError;
use crate::features::postproduction::exporter::export_render::ExportStage;
use crate::features::postproduction::exporter::export_render::export_render;
use crate::features::postproduction::exporter::hardware::detect_hardware;
use crate::features::postproduction::exporter::service::ExporterWorkspace;
use crate::features::project::models::ProjectError;
use crate::features::project::service::ProjectService;
use crate::features::workspace::session::WorkspaceSession;
use std::path::Path;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;

pub const KIND_EXPORTER: &str = "exporter";
const RENDER_KEY: &str = "renderId";

pub struct ExporterJob {
    workspace: ExporterWorkspace,
    dir: PathBuf,
    project_id: i64,
    render_id: i64,
    file_name: String,
}

impl ExporterJob {
    pub fn new(
        workspace: ExporterWorkspace,
        project_id: i64,
        render_id: i64,
        file_name: String,
    ) -> Self {
        let dir = workspace.dir().to_path_buf();
        Self {
            workspace,
            dir,
            project_id,
            render_id,
            file_name,
        }
    }
}

impl PipelineJob for ExporterJob {
    fn kind(&self) -> &'static str {
        KIND_EXPORTER
    }

    fn owner(&self) -> JobOwner {
        JobOwner::Project(self.project_id)
    }

    fn scope(&self) -> String {
        self.file_name.clone()
    }

    fn dir(&self) -> &Path {
        &self.dir
    }

    fn validate(&self, tasks: &[TaskRequest]) -> PipelineResult<()> {
        let expected = self.render_id.to_string();
        match tasks {
            [task] if task.chapter_id == expected => Ok(()),
            _ => Err(PipelineError::invalid(
                "an exporter pipeline renders exactly one render",
            )),
        }
    }

    fn schedule(&self) -> PipelineSchedule {
        PipelineSchedule::SEQUENTIAL_STEPS_SEQUENTIAL_SUBTASKS
    }

    fn prepare(&self) -> Result<(), String> {
        Ok(())
    }

    fn run(
        &self,
        _task: &PipelineTask,
        log: &TaskLog,
        progress: &dyn Fn(u8),
        cancel: &AtomicBool,
        subtasks: &Subtasks,
    ) -> Result<(), TaskOutcome> {
        subtasks.plan(&ExportStage::ALL.map(stage_request));
        let report = |line: &str| log.line(line);
        let enter = |stage: ExportStage| subtasks.enter(stage.id());
        let context = ExportContext {
            workspace: &self.workspace,
            hardware: &detect_hardware(),
            project_id: self.project_id,
            render_id: self.render_id,
            cancel,
            log: &report,
            enter: &enter,
            progress,
        };
        let exported = export_render(&context).map_err(outcome_of);
        subtasks.leave(&exported.as_ref().map(|_| ()).map_err(TaskOutcome::clone));
        log.set_result(&exported?);
        progress(100);
        Ok(())
    }
}

fn stage_request(stage: ExportStage) -> SubtaskRequest {
    SubtaskRequest {
        id: stage.id().to_string(),
        label: String::new(),
    }
}

fn outcome_of(error: ExportError) -> TaskOutcome {
    match error {
        ExportError::Cancelled => TaskOutcome::Cancelled,
        ExportError::Failed(detail) => TaskOutcome::Failed(detail),
    }
}

pub struct ExporterJobFactory {
    projects: ProjectService,
}

impl ExporterJobFactory {
    pub fn new(projects: ProjectService) -> Self {
        Self { projects }
    }
}

impl JobFactory for ExporterJobFactory {
    fn kind(&self) -> &'static str {
        KIND_EXPORTER
    }

    fn create(
        &self,
        session: &WorkspaceSession,
        owner: JobOwner,
        params: &serde_json::Value,
    ) -> PipelineResult<Box<dyn PipelineJob>> {
        let project_id = owner.require_project()?;
        let render_id = render_id_of(params)?;
        let projects = self.projects.open(session).map_err(pipeline_error)?;
        projects
            .with_project(project_id, |_, _| Ok::<_, ProjectError>(()))
            .map_err(pipeline_error)?;
        let workspace = ExporterWorkspace::new(projects);
        let file_name = workspace
            .render(project_id, render_id)
            .map_err(pipeline_error)?
            .file_name;
        Ok(Box::new(ExporterJob::new(
            workspace, project_id, render_id, file_name,
        )))
    }
}

fn render_id_of(params: &serde_json::Value) -> PipelineResult<i64> {
    params
        .get(RENDER_KEY)
        .and_then(serde_json::Value::as_i64)
        .ok_or_else(|| PipelineError::invalid("renderId is required"))
}
