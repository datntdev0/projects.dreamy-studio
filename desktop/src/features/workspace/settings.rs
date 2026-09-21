use crate::features::project::files::write_json;
use crate::features::project::models::ProjectError;
use crate::features::project::models::ProjectErrorCode;
use crate::features::project::models::ProjectResult;
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Map;
use serde_json::Value;
use std::fs;
use std::io::ErrorKind;
use std::path::Path;
use std::path::PathBuf;

pub const WORKSPACE_SETTINGS_FILE: &str = "settings.json";
const INVALID_FILE: &str = "settings.invalid.json";
const VERSION_KEY: &str = "version";
const VERSION: u64 = 1;

#[derive(Debug, Clone)]
pub struct WorkspaceSettingsFile {
    path: PathBuf,
    invalid: PathBuf,
}

impl WorkspaceSettingsFile {
    pub fn new(workspace_dir: &Path) -> Self {
        Self {
            path: workspace_dir.join(WORKSPACE_SETTINGS_FILE),
            invalid: workspace_dir.join(INVALID_FILE),
        }
    }

    pub fn read_section<T: DeserializeOwned + Default>(&self, key: &str) -> ProjectResult<T> {
        let Some(value) = self.read_document()?.remove(key) else {
            return Ok(T::default());
        };
        serde_json::from_value(value).map_err(|error| {
            ProjectError::new(
                ProjectErrorCode::Io,
                format!("{key} in {} is not valid: {error}", self.path.display()),
            )
        })
    }

    pub fn write_section<T: Serialize>(&self, key: &str, value: &T) -> ProjectResult<()> {
        let encoded = serde_json::to_value(value).map_err(|error| {
            ProjectError::new(
                ProjectErrorCode::Io,
                format!("cannot encode {key}: {error}"),
            )
        })?;
        let mut document = self.read_document()?;
        document.insert(VERSION_KEY.to_string(), Value::from(VERSION));
        document.insert(key.to_string(), encoded);
        write_json(&self.path, &Value::Object(document))
    }

    fn read_document(&self) -> ProjectResult<Map<String, Value>> {
        let text = match fs::read_to_string(&self.path) {
            Ok(text) => text,
            Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Map::new()),
            Err(error) => return Err(error.into()),
        };
        match serde_json::from_str::<Value>(&text) {
            Ok(Value::Object(document)) => Ok(document),
            _ => {
                fs::rename(&self.path, &self.invalid)?;
                Ok(Map::new())
            }
        }
    }
}
