use crate::features::workspace::session::WorkspaceSession;
use crate::features::workspace::sessions::WorkspaceSessions;
use std::ops::Deref;
use std::sync::Arc;
use tauri::AppHandle;
use tauri::Manager;
use tauri::Runtime;
use tauri::ipc::CommandArg;
use tauri::ipc::CommandItem;
use tauri::ipc::InvokeError;

pub struct WorkspaceScope<R: Runtime> {
    app: AppHandle<R>,
    session: Arc<WorkspaceSession>,
}

impl<R: Runtime> WorkspaceScope<R> {
    pub fn of_window(app: &AppHandle<R>, window: &str) -> Self {
        Self {
            app: app.clone(),
            session: app.state::<WorkspaceSessions>().of(window),
        }
    }

    pub fn pinned(app: &AppHandle<R>, session: &WorkspaceSession) -> Self {
        Self {
            app: app.clone(),
            session: Arc::new(session.pinned()),
        }
    }

    pub fn session(&self) -> &WorkspaceSession {
        &self.session
    }
}

impl<R: Runtime> Clone for WorkspaceScope<R> {
    fn clone(&self) -> Self {
        Self {
            app: self.app.clone(),
            session: self.session.clone(),
        }
    }
}

impl<R: Runtime> Deref for WorkspaceScope<R> {
    type Target = AppHandle<R>;

    fn deref(&self) -> &Self::Target {
        &self.app
    }
}

impl<'de, R: Runtime> CommandArg<'de, R> for WorkspaceScope<R> {
    fn from_command(command: CommandItem<'de, R>) -> Result<Self, InvokeError> {
        let webview = command.message.webview_ref();
        Ok(Self::of_window(webview.app_handle(), webview.label()))
    }
}
