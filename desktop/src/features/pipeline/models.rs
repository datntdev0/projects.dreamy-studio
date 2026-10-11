use crate::features::novel::translation::models::TranslationError;
use crate::models::error::BaseErrorCode;
use crate::models::error::Error;
use crate::models::error::error_codes;
use serde::Deserialize;
use serde::Serialize;
use std::fmt;

macro_rules! status_enum {
    ($name:ident) => {
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
        #[serde(rename_all = "snake_case")]
        pub enum $name {
            Queued,
            Running,
            Completed,
            Failed,
            Cancelled,
        }

        impl $name {
            pub fn as_str(self) -> &'static str {
                match self {
                    Self::Queued => "queued",
                    Self::Running => "running",
                    Self::Completed => "completed",
                    Self::Failed => "failed",
                    Self::Cancelled => "cancelled",
                }
            }

            pub fn parse(value: &str) -> Option<Self> {
                match value {
                    "queued" => Some(Self::Queued),
                    "running" => Some(Self::Running),
                    "completed" => Some(Self::Completed),
                    "failed" => Some(Self::Failed),
                    "cancelled" => Some(Self::Cancelled),
                    _ => None,
                }
            }
        }
    };
}

status_enum!(PipelineStatus);
status_enum!(TaskStatus);

impl TaskStatus {
    pub fn is_pending(self) -> bool {
        matches!(self, Self::Queued | Self::Running)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum LogLevel {
    Info,
    Ok,
    Warn,
    Err,
}

impl LogLevel {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Info => "info",
            Self::Ok => "ok",
            Self::Warn => "warn",
            Self::Err => "err",
        }
    }

    pub fn parse(value: &str) -> Self {
        match value {
            "ok" => Self::Ok,
            "warn" => Self::Warn,
            "err" => Self::Err,
            _ => Self::Info,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PipelineLogEntry {
    pub id: i64,
    pub task_id: Option<i64>,
    pub time: String,
    pub level: LogLevel,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubtaskRequest {
    pub id: String,
    #[serde(default)]
    pub label: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskRequest {
    pub chapter_id: String,
    #[serde(default)]
    pub passage: Option<usize>,
    #[serde(default)]
    pub segment_id: Option<String>,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub subtasks: Vec<SubtaskRequest>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RunPhase {
    Generating,
    Verifying,
}

impl RunPhase {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Generating => "generating",
            Self::Verifying => "verifying",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "generating" => Some(Self::Generating),
            "verifying" => Some(Self::Verifying),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum RunMode {
    Sequential,
    Concurrent,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PipelineSchedule {
    pub steps: RunMode,
    pub subtasks: Option<RunMode>,
}

impl PipelineSchedule {
    pub const CONCURRENT_STEPS: Self = Self {
        steps: RunMode::Concurrent,
        subtasks: None,
    };
    pub const SEQUENTIAL_STEPS: Self = Self {
        steps: RunMode::Sequential,
        subtasks: None,
    };
    pub const SEQUENTIAL_STEPS_CONCURRENT_SUBTASKS: Self = Self {
        steps: RunMode::Sequential,
        subtasks: Some(RunMode::Concurrent),
    };
    pub const CONCURRENT_STEPS_SEQUENTIAL_SUBTASKS: Self = Self {
        steps: RunMode::Concurrent,
        subtasks: Some(RunMode::Sequential),
    };
    pub const SEQUENTIAL_STEPS_SEQUENTIAL_SUBTASKS: Self = Self {
        steps: RunMode::Sequential,
        subtasks: Some(RunMode::Sequential),
    };

    pub fn step_holds_slot(self) -> bool {
        self.subtasks != Some(RunMode::Concurrent)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CheckLayer {
    Code,
    Llm,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PipelineIssue {
    #[serde(default)]
    pub code: String,
    pub message: String,
    #[serde(default)]
    pub target: Option<String>,
    #[serde(default)]
    pub label: Option<String>,
}

impl PipelineIssue {
    pub fn new(code: &str, message: impl Into<String>, target: Option<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
            target,
            label: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PipelineCheck {
    pub layer: CheckLayer,
    pub pass: bool,
    pub score: Option<f64>,
    pub issues: Vec<PipelineIssue>,
}

impl PipelineCheck {
    pub fn all_pass(checks: &[Self]) -> bool {
        checks.iter().all(|check| check.pass)
    }
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct TaskReport {
    pub result: String,
    pub session: String,
    pub checks: Vec<PipelineCheck>,
    pub attempts: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PipelineSubtask {
    pub id: String,
    pub label: String,
    pub status: TaskStatus,
    #[serde(default)]
    pub error: String,
    #[serde(default)]
    pub checks: Vec<PipelineCheck>,
    #[serde(default)]
    pub attempts: u32,
    #[serde(default)]
    pub phase: Option<RunPhase>,
    #[serde(default)]
    pub started_at: Option<String>,
    #[serde(default)]
    pub finished_at: Option<String>,
}

impl PipelineSubtask {
    pub fn queued(request: &SubtaskRequest) -> Self {
        Self {
            id: request.id.clone(),
            label: request.label.clone(),
            status: TaskStatus::Queued,
            error: String::new(),
            checks: Vec::new(),
            attempts: 0,
            phase: None,
            started_at: None,
            finished_at: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PipelineTask {
    pub id: i64,
    pub chapter_id: String,
    pub segment_id: Option<String>,
    pub passage: Option<usize>,
    pub label: String,
    pub status: TaskStatus,
    pub progress: u8,
    pub error: String,
    pub result: String,
    pub checks: Vec<PipelineCheck>,
    pub attempts: u32,
    pub session: String,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
    pub subtasks: Vec<PipelineSubtask>,
    pub phase: Option<RunPhase>,
}

impl PipelineTask {
    pub fn needs_review(&self) -> bool {
        self.status == TaskStatus::Completed && !PipelineCheck::all_pass(&self.checks)
    }

    pub fn subtask_ids(&self) -> Vec<String> {
        self.subtasks
            .iter()
            .map(|subtask| subtask.id.clone())
            .collect()
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PipelineSnapshot {
    pub id: i64,
    pub novel_id: Option<i64>,
    pub project_id: Option<i64>,
    pub kind: String,
    pub target: String,
    pub status: PipelineStatus,
    pub total: i64,
    pub done: i64,
    pub failed: i64,
    pub created_at: String,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
    pub params: serde_json::Value,
    pub tasks: Vec<PipelineTask>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum PipelineEvent {
    Started {
        pipeline: PipelineSnapshot,
    },
    Updated {
        pipeline: PipelineSnapshot,
    },
    Task {
        pipeline_id: i64,
        task: PipelineTask,
    },
    Finished {
        pipeline: PipelineSnapshot,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum JobOwner {
    Novel(i64),
    Project(i64),
}

impl JobOwner {
    pub fn of(novel_id: Option<i64>, project_id: Option<i64>) -> PipelineResult<Self> {
        match (novel_id, project_id) {
            (Some(id), None) => Ok(Self::Novel(id)),
            (None, Some(id)) => Ok(Self::Project(id)),
            _ => Err(PipelineError::invalid(
                "exactly one of novelId or projectId is required",
            )),
        }
    }

    pub fn filter(novel_id: Option<i64>, project_id: Option<i64>) -> PipelineResult<Option<Self>> {
        match (novel_id, project_id) {
            (None, None) => Ok(None),
            _ => Self::of(novel_id, project_id).map(Some),
        }
    }

    pub fn novel_id(self) -> Option<i64> {
        match self {
            Self::Novel(id) => Some(id),
            Self::Project(_) => None,
        }
    }

    pub fn project_id(self) -> Option<i64> {
        match self {
            Self::Project(id) => Some(id),
            Self::Novel(_) => None,
        }
    }

    pub fn require_novel(self) -> PipelineResult<i64> {
        self.novel_id()
            .ok_or_else(|| PipelineError::invalid("novelId is required"))
    }

    pub fn require_project(self) -> PipelineResult<i64> {
        self.project_id()
            .ok_or_else(|| PipelineError::invalid("projectId is required"))
    }
}

impl fmt::Display for JobOwner {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Novel(id) => write!(f, "novel {id}"),
            Self::Project(id) => write!(f, "project {id}"),
        }
    }
}

pub trait PipelineTarget: Send + Sync {
    fn deliver(&self, event: PipelineEvent) -> Result<(), String>;
}

error_codes! {
    pub enum PipelineErrorCode {
    }
}

pub type PipelineError = Error<PipelineErrorCode>;
pub type PipelineResult<T> = Result<T, PipelineError>;

impl From<TranslationError> for PipelineError {
    fn from(source: TranslationError) -> Self {
        source.recode(BaseErrorCode::InvalidInput)
    }
}
