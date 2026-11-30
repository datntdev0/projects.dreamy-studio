use crate::features::browser::models::BrowserError;
use crate::shared::config::AppConfig;
use std::fs;
use std::io::ErrorKind;
use std::path::Path;
use std::path::PathBuf;
use std::thread;
use std::time::Duration;

pub const NODE_ITEM: &str = "node";
const WORKER_SCRIPT: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/automation/dist/worker.mjs"
));
const WORKER_DIR: &str = "worker";
const WORKER_FILE: &str = "worker.mjs";
const BROWSER_DIR: &str = "browser";
const PROFILES_DIR: &str = "profiles";
const REMOVE_ATTEMPTS: u32 = 10;
const REMOVE_RETRY_DELAY: Duration = Duration::from_millis(300);

pub fn worker_script(config: &AppConfig) -> Result<PathBuf, BrowserError> {
    let directory = config.runtime_dir.join(NODE_ITEM).join(WORKER_DIR);
    let path = directory.join(WORKER_FILE);
    if fs::read_to_string(&path).ok().as_deref() != Some(WORKER_SCRIPT) {
        fs::create_dir_all(&directory).map_err(BrowserError::worker_failed)?;
        fs::write(&path, WORKER_SCRIPT).map_err(BrowserError::worker_failed)?;
    }
    Ok(path)
}

pub fn profile_dir(config: &AppConfig, id: &str) -> PathBuf {
    config
        .app_data_dir
        .join(BROWSER_DIR)
        .join(PROFILES_DIR)
        .join(id)
}

pub fn remove_profile(directory: &Path) -> Result<(), BrowserError> {
    let mut attempt = 1;
    loop {
        match fs::remove_dir_all(directory) {
            Ok(()) => return Ok(()),
            Err(error) if error.kind() == ErrorKind::NotFound => return Ok(()),
            Err(error) if attempt >= REMOVE_ATTEMPTS => {
                let message = format!("Cannot delete the browser profile: {error}");
                return Err(BrowserError::internal(message));
            }
            Err(_) => {
                attempt += 1;
                thread::sleep(REMOVE_RETRY_DELAY);
            }
        }
    }
}
