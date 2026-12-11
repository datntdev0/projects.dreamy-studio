use crate::features::preproduction::lookbook::models::LookbookKind;
use serde::Deserialize;
use serde::Serialize;

macro_rules! wire_enum {
    ($name:ident { $($variant:ident => $text:literal),* $(,)? }) => {
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
        pub enum $name {
            $(#[serde(rename = $text)] $variant,)*
        }

        impl $name {

            pub fn as_str(self) -> &'static str {
                match self {
                    $(Self::$variant => $text,)*
                }
            }

            #[allow(dead_code)]
            pub fn parse(value: &str) -> Option<Self> {
                match value {
                    $($text => Some(Self::$variant),)*
                    _ => None,
                }
            }
        }
    };
}

wire_enum!(WorkflowTemplate { Audiobook => "audiobook" });

wire_enum!(Narration {
    Narrator => "narrator",
    Cast => "cast",
});

wire_enum!(WorkflowMode {
    Auto => "auto",
    Checkpoint => "checkpoint",
});

wire_enum!(WorkflowStep {
    Script => "script",
    Voices => "voices",
    Audio => "audio",
    LookbookDescription => "lookbookDescription",
    LookbookVisual => "lookbookVisual",
    Beats => "beats",
    Images => "images",
    Timeline => "timeline",
});

wire_enum!(RunStatus {
    Running => "running",
    Review => "review",
    Paused => "paused",
    Failed => "failed",
    Completed => "completed",
    Cancelled => "cancelled",
});

wire_enum!(TaskState {
    Pending => "pending",
    Queued => "queued",
    Running => "running",
    Verifying => "verifying",
    Review => "review",
    Done => "done",
    Failed => "failed",
    Skipped => "skipped",
});

wire_enum!(WaitReason {
    Step => "step",
    Checkpoint => "checkpoint",
    Lane => "lane",
});

wire_enum!(CheckLayer {
    Code => "code",
    Llm => "llm",
    Vision => "vision",
});

wire_enum!(ControlAction {
    Pause => "pause",
    Resume => "resume",
    Cancel => "cancel",
    Retry => "retry",
    Skip => "skip",
    Rerun => "rerun",
});

wire_enum!(ReviewDecision {
    Approve => "approve",
    Regenerate => "regenerate",
});

wire_enum!(LogLevel {
    Info => "info",
    Ok => "ok",
    Warn => "warn",
    Err => "err",
    Check => "check",
});

impl TaskState {
    pub fn is_settled(self) -> bool {
        matches!(self, Self::Done | Self::Skipped)
    }

    pub fn is_active(self) -> bool {
        matches!(self, Self::Running | Self::Verifying)
    }
}

impl RunStatus {
    pub fn is_open(self) -> bool {
        matches!(self, Self::Running | Self::Review | Self::Paused)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowChapter {
    pub id: String,
    pub seq: i64,
    pub title: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowIssue {
    pub code: String,
    pub message: String,
    pub target: Option<String>,
    #[serde(default)]
    pub label: Option<String>,
}

impl WorkflowIssue {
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
pub struct WorkflowCheck {
    pub layer: CheckLayer,
    pub pass: bool,
    pub score: Option<f64>,
    pub issues: Vec<WorkflowIssue>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskScope {
    pub chapter_ids: Vec<String>,
    pub entry_id: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub variant_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TaskPlan {
    pub id: String,
    pub label: String,
    pub scope: TaskScope,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowTask {
    pub id: String,
    pub step: WorkflowStep,
    pub scope: TaskScope,
    pub label: String,
    pub state: TaskState,
    pub progress: u8,
    pub note: String,
    pub attempts: u32,
    pub wait_reason: Option<WaitReason>,
    pub pipeline_id: Option<i64>,
    pub checks: Vec<WorkflowCheck>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowDeliverable {
    pub id: i64,
    pub task_id: String,
    pub step: WorkflowStep,
    pub summary: String,
    pub saved_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowReview {
    pub id: i64,
    pub task_id: String,
    pub step: WorkflowStep,
    pub summary: String,
    pub checks: Vec<WorkflowCheck>,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowLogEntry {
    pub time: String,
    pub level: LogLevel,
    pub step: Option<WorkflowStep>,
    pub task_id: Option<String>,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowRun {
    pub id: i64,
    pub project_id: i64,
    pub template: WorkflowTemplate,
    pub mode: WorkflowMode,
    pub status: RunStatus,
    pub overwrite: bool,
    pub max_attempts: u32,
    pub beat_seconds: u32,
    pub narration: Narration,
    pub heading: bool,
    pub pause: bool,
    pub lookbook_kinds: Vec<LookbookKind>,
    pub chapters: Vec<WorkflowChapter>,
    pub steps: Vec<WorkflowStep>,
    pub gates: Vec<WorkflowStep>,
    pub planned: Vec<WorkflowStep>,
    pub tasks: Vec<WorkflowTask>,
    pub deliverables: Vec<WorkflowDeliverable>,
    pub reviews: Vec<WorkflowReview>,
    pub activity: Vec<WorkflowLogEntry>,
    pub created_at: String,
    pub updated_at: String,
}

impl WorkflowRun {
    pub fn task(&self, step: WorkflowStep, task_id: &str) -> Option<&WorkflowTask> {
        self.tasks
            .iter()
            .find(|task| task.step == step && task.id == task_id)
    }

    pub fn step_tasks(&self, step: WorkflowStep) -> impl Iterator<Item = &WorkflowTask> {
        self.tasks.iter().filter(move |task| task.step == step)
    }

    pub fn is_planned(&self, step: WorkflowStep) -> bool {
        self.planned.contains(&step)
    }

    pub fn chapter(&self, chapter_id: &str) -> Option<&WorkflowChapter> {
        self.chapters
            .iter()
            .find(|chapter| chapter.id == chapter_id)
    }

    pub fn scope_chapters(&self, scope: &TaskScope) -> Option<Vec<WorkflowChapter>> {
        scope
            .chapter_ids
            .iter()
            .map(|id| self.chapter(id).cloned())
            .collect()
    }

    pub fn is_gate(&self, step: WorkflowStep) -> bool {
        self.mode == WorkflowMode::Checkpoint && self.gates.contains(&step)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowStartRequest {
    pub project_id: i64,
    pub template: WorkflowTemplate,
    pub mode: WorkflowMode,
    pub overwrite: bool,
    pub max_attempts: u32,
    pub chapter_ids: Vec<String>,
    pub beat_seconds: u32,
    pub narration: Narration,
    pub heading: bool,
    pub pause: bool,
    pub lookbook_kinds: Vec<LookbookKind>,
    pub steps: Vec<WorkflowStep>,
    pub gates: Vec<WorkflowStep>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ControlTarget {
    #[serde(default)]
    pub step: Option<WorkflowStep>,
    #[serde(default)]
    pub task_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum WorkflowEvent {
    RunUpdated { run: WorkflowRun },
}

pub trait WorkflowSink: Send + Sync {
    fn deliver(&self, event: WorkflowEvent) -> bool;
}
