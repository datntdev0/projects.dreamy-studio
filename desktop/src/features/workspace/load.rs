use crate::infra::storage::StorageError;
use serde::Serialize;
use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum LoadMode {
    Create,
    Open,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LoadStep {
    Folder,
    Database,
}

impl LoadStep {
    pub const ALL: [LoadStep; 2] = [LoadStep::Folder, LoadStep::Database];

    pub fn as_str(self) -> &'static str {
        match self {
            LoadStep::Folder => "folder",
            LoadStep::Database => "database",
        }
    }
}

impl fmt::Display for LoadStep {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum StepState {
    Running,
    Done,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum LoadEvent {
    Started {
        mode: LoadMode,
        name: String,
        path: String,
    },
    Step {
        id: LoadStep,
        state: StepState,
        #[serde(skip_serializing_if = "Option::is_none")]
        detail: Option<String>,
    },
    Progress {
        percent: u8,
    },
}

pub trait LoadEventSink {
    fn emit(&self, event: LoadEvent);
}

impl<F: Fn(LoadEvent)> LoadEventSink for F {
    fn emit(&self, event: LoadEvent) {
        self(event)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LoadErrorCode {
    FolderMissing,
    FolderNotDirectory,
    FolderNotReadable,
    FolderNotWritable,
    DbCorrupt,
    DbNewerVersion,
    DbMigrationFailed,
    DbIo,
    LogsFailed,
    BackendMissing,
    BackendStartFailed,
    BackendTimeout,
}

impl LoadErrorCode {
    pub fn as_str(self) -> &'static str {
        match self {
            LoadErrorCode::FolderMissing => "folder_missing",
            LoadErrorCode::FolderNotDirectory => "folder_not_directory",
            LoadErrorCode::FolderNotReadable => "folder_not_readable",
            LoadErrorCode::FolderNotWritable => "folder_not_writable",
            LoadErrorCode::DbCorrupt => "db_corrupt",
            LoadErrorCode::DbNewerVersion => "db_newer_version",
            LoadErrorCode::DbMigrationFailed => "db_migration_failed",
            LoadErrorCode::DbIo => "db_io",
            LoadErrorCode::LogsFailed => "logs_failed",
            LoadErrorCode::BackendMissing => "backend_missing",
            LoadErrorCode::BackendStartFailed => "backend_start_failed",
            LoadErrorCode::BackendTimeout => "backend_timeout",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LoadError {
    pub step: LoadStep,
    pub code: LoadErrorCode,
    pub detail: String,
}

impl LoadError {
    pub fn new(step: LoadStep, code: LoadErrorCode, detail: impl Into<String>) -> Self {
        Self {
            step,
            code,
            detail: detail.into(),
        }
    }

    pub fn from_storage(step: LoadStep, error: &StorageError) -> Self {
        let (code, detail) = storage_failure(error);
        Self::new(step, code, detail)
    }
}

pub fn storage_failure(error: &StorageError) -> (LoadErrorCode, String) {
    match error {
        StorageError::Corrupt(detail) => (LoadErrorCode::DbCorrupt, detail.clone()),
        StorageError::NewerVersion => (LoadErrorCode::DbNewerVersion, error.to_string()),
        StorageError::Migration { .. } | StorageError::InvalidScript(_) => {
            (LoadErrorCode::DbMigrationFailed, error.to_string())
        }
        StorageError::Io(source) => (LoadErrorCode::DbIo, source.to_string()),
        StorageError::Db(source) => (LoadErrorCode::DbIo, source.to_string()),
        StorageError::Cancelled => (LoadErrorCode::DbIo, error.to_string()),
    }
}

impl fmt::Display for LoadError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "{} failed ({}): {}",
            self.step,
            self.code.as_str(),
            self.detail
        )
    }
}

impl std::error::Error for LoadError {}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LoadRequest {
    pub path: String,
    pub relocate_from: Option<String>,
    pub has_live_runs: bool,
}

impl LoadRequest {
    pub fn new(path: impl Into<String>, relocate_from: Option<String>) -> Self {
        Self {
            path: path.into(),
            relocate_from,
            has_live_runs: false,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "result", rename_all = "snake_case")]
pub enum LoadOutcome {
    Ready {
        name: String,
        path: String,
        mode: LoadMode,
    },
    Cancelled,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(tag = "result", rename_all = "snake_case")]
pub enum CancelOutcome {
    Cancelled,
    AlreadyEntered,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "result", rename_all = "snake_case")]
pub enum EnterOutcome {
    Entered { name: String, path: String },
    Cancelled,
}
