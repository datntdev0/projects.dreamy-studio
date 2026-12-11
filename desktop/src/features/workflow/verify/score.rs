use crate::features::workflow::models::CheckLayer;
use crate::features::workflow::models::WorkflowCheck;
use crate::features::workflow::models::WorkflowIssue;
use serde::Deserialize;

pub const AUTO_PASS_SCORE: f64 = 0.8;
pub const WARN_SCORE: f64 = 0.6;
pub const JSON_ONLY: &str = "Reply with ONLY one JSON object, no prose, no code fence.";
const LOW_SCORE: &str = "low_score";
const UNAVAILABLE: &str = "checker_unavailable";
const INVALID_REPLY: &str = "invalid_reply";

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ReplyIssue {
    pub code: String,
    pub message: String,
    pub target: Option<String>,
}

impl ReplyIssue {
    pub fn into_issue(self) -> WorkflowIssue {
        WorkflowIssue {
            code: if self.code.is_empty() {
                "review".to_string()
            } else {
                self.code
            },
            message: self.message,
            target: self.target.filter(|target| !target.trim().is_empty()),
            label: None,
        }
    }
}

pub fn is_app_note(code: &str) -> bool {
    code == LOW_SCORE || code == UNAVAILABLE
}

pub fn scored_check(
    layer: CheckLayer,
    score: f64,
    mut issues: Vec<WorkflowIssue>,
) -> WorkflowCheck {
    let score = score.clamp(0.0, 1.0);
    let pass = score >= WARN_SCORE;
    if pass && score < AUTO_PASS_SCORE {
        issues.push(WorkflowIssue::new(
            LOW_SCORE,
            format!("điểm {score:.2} thấp hơn ngưỡng tự duyệt"),
            None,
        ));
    }
    WorkflowCheck {
        layer,
        pass,
        score: Some(score),
        issues,
    }
}

pub fn unavailable(layer: CheckLayer, reason: &str) -> WorkflowCheck {
    WorkflowCheck {
        layer,
        pass: true,
        score: None,
        issues: vec![WorkflowIssue::new(UNAVAILABLE, reason, None)],
    }
}

pub fn invalid_reply(layer: CheckLayer, reason: &str) -> WorkflowCheck {
    WorkflowCheck {
        layer,
        pass: false,
        score: None,
        issues: vec![WorkflowIssue::new(INVALID_REPLY, reason, None)],
    }
}

pub fn code_check(issues: Vec<WorkflowIssue>) -> WorkflowCheck {
    WorkflowCheck {
        layer: CheckLayer::Code,
        pass: issues.is_empty(),
        score: None,
        issues,
    }
}
