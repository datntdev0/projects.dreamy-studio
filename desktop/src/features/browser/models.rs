use crate::features::settings::install::InstallView;
use serde::Deserialize;
use serde::Serialize;
use serde_json::Value;
use std::fmt;

pub const GOOGLE_FLOW: &str = "google-flow";

pub struct SessionProfile {
    pub id: &'static str,
    pub name: &'static str,
    pub site: &'static str,
    pub services: &'static [&'static str],
}

pub const PROFILES: [SessionProfile; 1] = [SessionProfile {
    id: GOOGLE_FLOW,
    name: "Google Flow",
    site: "https://flow.google.com/",
    services: &["image"],
}];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BrowserErrorCode {
    SessionExpired,
    QuotaExceeded,
    PolicyRejected,
    NeedsConsent,
    ProviderChanged,
    Timeout,
    Cancelled,
    InvalidRequest,
    Internal,
    RuntimeMissing,
    WorkerFailed,
}

impl BrowserErrorCode {
    pub fn from_worker(code: &str) -> Self {
        serde_json::from_value(Value::String(code.to_string())).unwrap_or(Self::Internal)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserError {
    pub code: BrowserErrorCode,
    pub message: String,
}

impl BrowserError {
    pub fn new(code: BrowserErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    pub fn internal(message: impl fmt::Display) -> Self {
        Self::new(BrowserErrorCode::Internal, message.to_string())
    }

    pub fn worker_failed(message: impl fmt::Display) -> Self {
        Self::new(BrowserErrorCode::WorkerFailed, message.to_string())
    }
}

impl fmt::Display for BrowserError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.message)
    }
}

impl std::error::Error for BrowserError {}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum BrowserSessionStatus {
    None,
    Checking,
    SignedIn,
    SignedOut,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserSessionView {
    pub id: String,
    pub name: String,
    pub site: String,
    pub services: Vec<String>,
    pub runtime: InstallView,
    pub running: bool,
    pub status: BrowserSessionStatus,
    pub account_hint: String,
    pub models: Vec<String>,
    pub checked_at: Option<i64>,
    pub error: String,
    pub show_window: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct SessionCheck {
    pub signed_in: bool,
    pub email: Option<String>,
    pub name: Option<String>,
    pub paygate_tier: Option<String>,
    pub models: Vec<String>,
}
