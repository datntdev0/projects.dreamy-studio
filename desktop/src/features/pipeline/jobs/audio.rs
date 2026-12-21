use crate::features::backend::service::Synthesizer;
use crate::features::library::service::LibraryService;
use crate::features::pipeline::job::JobFactory;
use crate::features::pipeline::job::PipelineJob;
use crate::features::pipeline::job::TaskOutcome;
use crate::features::pipeline::log::TaskLog;
use crate::features::pipeline::models::JobOwner;
use crate::features::pipeline::models::LogLevel;
use crate::features::pipeline::models::PipelineError;
use crate::features::pipeline::models::PipelineErrorCode;
use crate::features::pipeline::models::PipelineResult;
use crate::features::pipeline::models::PipelineSchedule;
use crate::features::pipeline::models::PipelineTask;
use crate::features::pipeline::models::TaskRequest;
use crate::features::pipeline::subtask::SubtaskOutcome;
use crate::features::pipeline::subtask::Subtasks;
use crate::features::pipeline::subtask::any_cancelled;
use crate::features::pipeline::subtask::failures;
use crate::features::preproduction::scripting::files::require_safe_id;
use crate::features::preproduction::scripting::files::require_unit_id;
use crate::features::production::audiobook::models::AudioRecord;
use crate::features::production::audiobook::models::SegmentRequest;
use crate::features::production::audiobook::service::AudiobookWorkspace;
use crate::features::production::audiobook::voice::LibrarySpeaker;
use crate::features::production::audiobook::voice::SegmentVoice;
use crate::features::project::models::ProjectError;
use crate::features::project::service::ProjectService;
use crate::features::workspace::session::WorkspaceSession;
use crate::models::error::BaseErrorCode;
use crate::models::error::Error;
use crate::models::error::ErrorCode;
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::Ordering;

pub const KIND_AUDIO: &str = "audio";
const DEFAULT_SCOPE: &str = "audio";

type Segment<'a> = (&'a str, &'a SegmentRequest);

pub struct AudioJob {
    audiobook: AudiobookWorkspace,
    project_id: i64,
    scope: String,
    requests: BTreeMap<String, SegmentRequest>,
    voice: Arc<dyn SegmentVoice>,
}

impl AudioJob {
    pub fn new(
        audiobook: AudiobookWorkspace,
        project_id: i64,
        requests: BTreeMap<String, SegmentRequest>,
        voice: Arc<dyn SegmentVoice>,
    ) -> Self {
        Self {
            audiobook,
            project_id,
            scope: DEFAULT_SCOPE.to_string(),
            requests,
            voice,
        }
    }

    pub fn with_scope(mut self, scope: &str) -> Self {
        self.scope = scope.to_string();
        self
    }

    fn request_of(&self, segment_id: &str) -> Result<&SegmentRequest, String> {
        self.requests
            .get(segment_id)
            .ok_or_else(|| format!("segment {segment_id} has no request"))
    }

    fn validate_segment(&self, segment_id: &str) -> PipelineResult<()> {
        require_safe_id("block", segment_id).map_err(pipeline_error)?;
        let request = self
            .request_of(segment_id)
            .map_err(PipelineError::invalid)?;
        if request.text.trim().is_empty() {
            return Err(PipelineError::invalid(format!(
                "segment {segment_id} text must not be empty"
            )));
        }
        Ok(())
    }

    fn segments_of<'a>(
        &'a self,
        task: &'a PipelineTask,
    ) -> Result<Vec<(String, Segment<'a>)>, String> {
        task.subtasks
            .iter()
            .map(|subtask| {
                let request = self.request_of(&subtask.id)?;
                Ok((subtask.id.clone(), (subtask.id.as_str(), request)))
            })
            .collect()
    }

    fn generate(
        &self,
        unit_id: &str,
        (segment_id, request): &Segment,
        log: &TaskLog,
        cancel: &AtomicBool,
    ) -> Result<AudioRecord, TaskOutcome> {
        log.line(&format!(
            "generating segment {segment_id} of {unit_id} with voice {}",
            request.voice
        ));
        let record = self
            .audiobook
            .generate_unless(
                self.project_id,
                unit_id,
                segment_id,
                request,
                self.voice.as_ref(),
                cancel,
            )
            .map_err(|error| TaskOutcome::Failed(error.detail))?
            .ok_or(TaskOutcome::Cancelled)?;
        log.line(&format!(
            "saved segment {segment_id}: {:.2}s of audio",
            record.dur
        ));
        Ok(record)
    }
}

impl PipelineJob for AudioJob {
    fn kind(&self) -> &'static str {
        KIND_AUDIO
    }

    fn owner(&self) -> JobOwner {
        JobOwner::Project(self.project_id)
    }

    fn scope(&self) -> String {
        self.scope.clone()
    }

    fn dir(&self) -> &Path {
        self.audiobook.dir()
    }

    fn validate(&self, tasks: &[TaskRequest]) -> PipelineResult<()> {
        for task in tasks {
            require_unit_id(&task.chapter_id).map_err(pipeline_error)?;
            if task.subtasks.is_empty() {
                return Err(PipelineError::invalid(format!(
                    "unit {} has no segments",
                    task.chapter_id
                )));
            }
            for subtask in &task.subtasks {
                self.validate_segment(&subtask.id)?;
            }
        }
        Ok(())
    }

    fn schedule(&self) -> PipelineSchedule {
        PipelineSchedule::SEQUENTIAL_STEPS_CONCURRENT_SUBTASKS
    }

    fn params(&self) -> serde_json::Value {
        serde_json::json!({ "requests": self.requests })
    }

    fn prepare(&self) -> Result<(), String> {
        Ok(())
    }

    fn run(
        &self,
        task: &PipelineTask,
        log: &TaskLog,
        progress: &dyn Fn(u8),
        cancel: &AtomicBool,
        subtasks: &Subtasks,
    ) -> Result<(), TaskOutcome> {
        if cancel.load(Ordering::SeqCst) {
            return Err(TaskOutcome::Cancelled);
        }
        let segments = self.segments_of(task).map_err(TaskOutcome::Failed)?;
        log.line(&format!(
            "generating {} segments of {}",
            segments.len(),
            task.chapter_id
        ));
        let outcomes = subtasks.run(
            &segments,
            |segment| self.generate(&task.chapter_id, segment, log, cancel),
            &|done, total| progress(percent(done, total)),
        );
        summarize(&outcomes, log)
    }
}

pub struct AudioJobFactory {
    projects: ProjectService,
    library: LibraryService,
    synthesizer: Arc<dyn Synthesizer>,
}

impl AudioJobFactory {
    pub fn new(
        projects: ProjectService,
        library: LibraryService,
        synthesizer: Arc<dyn Synthesizer>,
    ) -> Self {
        Self {
            projects,
            library,
            synthesizer,
        }
    }
}

impl JobFactory for AudioJobFactory {
    fn kind(&self) -> &'static str {
        KIND_AUDIO
    }

    fn create(
        &self,
        session: &WorkspaceSession,
        owner: JobOwner,
        params: &serde_json::Value,
    ) -> PipelineResult<Box<dyn PipelineJob>> {
        let project_id = owner.require_project()?;
        let projects = self.projects.open(session).map_err(pipeline_error)?;
        projects
            .with_project(project_id, |_, _| Ok::<_, ProjectError>(()))
            .map_err(pipeline_error)?;
        let library = self
            .library
            .open(session)
            .map_err(|error| PipelineError::new(PipelineErrorCode::NoWorkspace, error.detail))?;
        let voice = Arc::new(LibrarySpeaker::new(library, self.synthesizer.clone()));
        let job = AudioJob::new(
            AudiobookWorkspace::new(projects),
            project_id,
            requests_of(params)?,
            voice,
        );
        Ok(Box::new(match scope_of(params) {
            Some(scope) => job.with_scope(scope),
            None => job,
        }))
    }
}

pub fn requests_of(params: &serde_json::Value) -> PipelineResult<BTreeMap<String, SegmentRequest>> {
    let raw = params
        .get("requests")
        .cloned()
        .ok_or_else(|| PipelineError::invalid("requests are required"))?;
    serde_json::from_value(raw)
        .map_err(|error| PipelineError::invalid(format!("requests are malformed: {error}")))
}

fn summarize(outcomes: &[SubtaskOutcome<AudioRecord>], log: &TaskLog) -> Result<(), TaskOutcome> {
    let failed = failures(outcomes);
    for (segment_id, error) in &failed {
        log.level(
            LogLevel::Warn,
            &format!("segment {segment_id} failed: {error}"),
        );
    }
    if let Some((_, error)) = failed.first() {
        return Err(TaskOutcome::Failed(format!(
            "{} of {} segments failed: {error}",
            failed.len(),
            outcomes.len()
        )));
    }
    if any_cancelled(outcomes) {
        return Err(TaskOutcome::Cancelled);
    }
    let seconds: f64 = outcomes
        .iter()
        .filter_map(|outcome| outcome.result.as_ref().ok())
        .map(|record| record.dur)
        .sum();
    log.set_result(&format!(
        "saved {} segments ({seconds:.2}s of audio)",
        outcomes.len()
    ));
    Ok(())
}

fn percent(done: usize, total: usize) -> u8 {
    u8::try_from(done * 100 / total.max(1)).unwrap_or(100)
}

fn scope_of(params: &serde_json::Value) -> Option<&str> {
    params
        .get("target")
        .and_then(serde_json::Value::as_str)
        .filter(|scope| !scope.trim().is_empty())
}

pub fn pipeline_error<C: ErrorCode>(error: Error<C>) -> PipelineError {
    error.recode(BaseErrorCode::InvalidInput)
}

#[cfg(test)]
#[path = "../../../../test/features/pipeline/jobs/audio.test.rs"]
mod tests;
