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
    Lookbook => "lookbook",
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

wire_enum!(CellState {
    Pending => "pending",
    Queued => "queued",
    Running => "running",
    Verifying => "verifying",
    Review => "review",
    Done => "done",
    Failed => "failed",
    Skipped => "skipped",
});

wire_enum!(RunOrder {
    Pipelined => "pipelined",
    Chapter => "chapter",
    Step => "step",
});

wire_enum!(WaitReason {
    Previous => "previous",
    Checkpoint => "checkpoint",
    Lane => "lane",
    Chapter => "chapter",
    Step => "step",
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
    Reorder => "reorder",
    Prioritize => "prioritize",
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

impl CellState {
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
    pub priority: i64,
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

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowCell {
    pub chapter_id: String,
    pub step: WorkflowStep,
    pub state: CellState,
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
    pub chapter_id: String,
    pub step: WorkflowStep,
    pub summary: String,
    pub saved_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowReview {
    pub id: i64,
    pub chapter_id: String,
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
    pub chapter_id: Option<String>,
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
    pub order: RunOrder,
    pub max_attempts: u32,
    pub beat_seconds: u32,
    pub narration: Narration,
    pub heading: bool,
    pub pause: bool,
    pub chapters: Vec<WorkflowChapter>,
    pub steps: Vec<WorkflowStep>,
    pub gates: Vec<WorkflowStep>,
    pub cells: Vec<WorkflowCell>,
    pub deliverables: Vec<WorkflowDeliverable>,
    pub reviews: Vec<WorkflowReview>,
    pub activity: Vec<WorkflowLogEntry>,
    pub created_at: String,
    pub updated_at: String,
}

impl WorkflowRun {
    pub fn cell(&self, chapter_id: &str, step: WorkflowStep) -> Option<&WorkflowCell> {
        self.cells
            .iter()
            .find(|cell| cell.chapter_id == chapter_id && cell.step == step)
    }

    pub fn chapter(&self, chapter_id: &str) -> Option<&WorkflowChapter> {
        self.chapters
            .iter()
            .find(|chapter| chapter.id == chapter_id)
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
    pub order: RunOrder,
    pub max_attempts: u32,
    pub chapter_ids: Vec<String>,
    pub beat_seconds: u32,
    pub narration: Narration,
    pub heading: bool,
    pub pause: bool,
    pub steps: Vec<WorkflowStep>,
    pub gates: Vec<WorkflowStep>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ControlTarget {
    #[serde(default)]
    pub order: Option<RunOrder>,
    #[serde(default)]
    pub chapter_id: Option<String>,
    #[serde(default)]
    pub step: Option<WorkflowStep>,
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
