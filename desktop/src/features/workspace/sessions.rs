use crate::features::workspace::session::WorkspaceSession;
use crate::features::workspace::session::lock;
use std::collections::HashMap;
use std::sync::Arc;
use std::sync::Mutex;

#[derive(Default)]
pub struct WorkspaceSessions {
    windows: Mutex<HashMap<String, Arc<WorkspaceSession>>>,
}

impl WorkspaceSessions {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn close(&self, window: &str) -> Option<Arc<WorkspaceSession>> {
        lock(&self.windows).remove(window)
    }

    pub fn find(&self, path: &str) -> Option<Arc<WorkspaceSession>> {
        lock(&self.windows)
            .values()
            .find(|session| session.is_current(path))
            .cloned()
    }

    pub fn is_open_elsewhere(&self, window: &str, path: &str) -> bool {
        lock(&self.windows)
            .iter()
            .any(|(label, session)| label != window && session.is_current(path))
    }

    pub fn is_open_in(&self, window: &str, path: &str) -> bool {
        lock(&self.windows)
            .get(window)
            .is_some_and(|session| session.is_current(path))
    }

    pub fn of(&self, window: &str) -> Arc<WorkspaceSession> {
        lock(&self.windows)
            .entry(window.to_string())
            .or_default()
            .clone()
    }
}
