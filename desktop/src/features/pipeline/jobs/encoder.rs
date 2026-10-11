use crate::features::pipeline::job::JobFactory;
use crate::features::pipeline::job::PipelineJob;
use crate::features::pipeline::job::TaskOutcome;
use crate::features::pipeline::jobs::audio::pipeline_error;
use crate::features::pipeline::log::TaskLog;
use crate::features::pipeline::models::JobOwner;
use crate::features::pipeline::models::PipelineError;
use crate::features::pipeline::models::PipelineResult;
use crate::features::pipeline::models::PipelineTask;
use crate::features::pipeline::models::TaskRequest;
use crate::features::pipeline::subtask::Subtasks;
use crate::features::postproduction::exporter::export_render::ExportContext;
use crate::features::postproduction::exporter::export_render::ExportError;
use crate::features::postproduction::exporter::export_render::export_render;
use crate::features::postproduction::exporter::hardware::detect_hardware;
use crate::features::postproduction::exporter::service::EncoderWorkspace;
use crate::features::project::models::ProjectError;
use crate::features::project::service::ProjectService;
use crate::features::workspace::session::WorkspaceSession;
use std::path::Path;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;

pub const KIND_ENCODER: &str = "encoder";
const SCOPE: &str = "encoder";
const RENDER_KEY: &str = "renderId";

pub struct EncoderJob {
    workspace: EncoderWorkspace,
    dir: PathBuf,
    project_id: i64,
    render_id: i64,
}

impl EncoderJob {
    pub fn new(workspace: EncoderWorkspace, project_id: i64, render_id: i64) -> Self {
        let dir = workspace.dir().to_path_buf();
        Self {
            workspace,
            dir,
            project_id,
            render_id,
        }
    }
}

impl PipelineJob for EncoderJob {
    fn kind(&self) -> &'static str {
        KIND_ENCODER
    }

    fn owner(&self) -> JobOwner {
        JobOwner::Project(self.project_id)
    }

    fn scope(&self) -> String {
        SCOPE.to_string()
    }

    fn dir(&self) -> &Path {
        &self.dir
    }

    fn validate(&self, tasks: &[TaskRequest]) -> PipelineResult<()> {
        let expected = self.render_id.to_string();
        match tasks {
            [task] if task.chapter_id == expected => Ok(()),
            _ => Err(PipelineError::invalid(
                "an encoder pipeline renders exactly one render",
            )),
        }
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
        _subtasks: &Subtasks,
    ) -> Result<(), TaskOutcome> {
        let report = |line: &str| log.line(line);
        let context = ExportContext {
            workspace: &self.workspace,
            hardware: &detect_hardware(),
            project_id: self.project_id,
            render_id: self.render_id,
            cancel,
            log: &report,
            progress,
        };
        export_render(&context).map_err(outcome_of)?;
        progress(100);
        Ok(())
    }
}

fn outcome_of(error: ExportError) -> TaskOutcome {
    match error {
        ExportError::Cancelled => TaskOutcome::Cancelled,
        ExportError::Failed(detail) => TaskOutcome::Failed(detail),
    }
}

pub struct EncoderJobFactory {
    projects: ProjectService,
}

impl EncoderJobFactory {
    pub fn new(projects: ProjectService) -> Self {
        Self { projects }
    }
}

impl JobFactory for EncoderJobFactory {
    fn kind(&self) -> &'static str {
        KIND_ENCODER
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
        Ok(Box::new(EncoderJob::new(
            EncoderWorkspace::new(projects),
            project_id,
            render_id,
        )))
    }
}

fn render_id_of(params: &serde_json::Value) -> PipelineResult<i64> {
    params
        .get(RENDER_KEY)
        .and_then(serde_json::Value::as_i64)
        .ok_or_else(|| PipelineError::invalid("renderId is required"))
}
