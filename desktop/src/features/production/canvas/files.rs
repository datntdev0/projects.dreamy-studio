use crate::features::production::canvas::models::CanvasFile;
use crate::features::production::canvas::models::CanvasOutput;
use crate::features::production::canvas::models::FlowProjectLink;
use crate::features::project::files::read_json;
use crate::features::project::files::write_json;
use crate::models::error::AppResult;
use serde_json::Value;
use std::collections::HashSet;
use std::fs;
use std::io::ErrorKind;
use std::path::Path;
use std::path::PathBuf;

const CANVAS_DIR: &str = "canvas";
const GRAPH_FILE: &str = "graph.json";
const FLOW_FILE: &str = "flow.json";
const OUTPUTS_DIR: &str = "outputs";
const LATEST_FILE: &str = "latest.json";
const OUTPUT_EXTENSION: &str = "png";

#[derive(Debug, Clone)]
pub struct CanvasFiles {
    dir: PathBuf,
}

impl CanvasFiles {
    pub fn new(project_dir: &Path) -> Self {
        Self {
            dir: project_dir.join(CANVAS_DIR),
        }
    }

    pub fn read_graph(&self) -> AppResult<Option<CanvasFile>> {
        read_json(&self.graph_path())
    }

    pub fn write_graph(&self, file: &CanvasFile) -> AppResult<()> {
        write_json(&self.graph_path(), file)
    }

    pub fn read_flow_project(&self) -> AppResult<Option<String>> {
        let link: Option<FlowProjectLink> = read_json(&self.dir.join(FLOW_FILE))?;
        Ok(link.and_then(|link| link.flow_project_id))
    }

    pub fn write_flow_project(&self, flow_project_id: &str) -> AppResult<()> {
        write_json(
            &self.dir.join(FLOW_FILE),
            &FlowProjectLink {
                flow_project_id: Some(flow_project_id.to_string()),
            },
        )
    }

    pub fn output_path(&self, node_id: &str, generated_at: i64) -> AppResult<PathBuf> {
        let dir = self.outputs_dir(node_id);
        fs::create_dir_all(&dir)?;
        Ok(dir.join(format!("{generated_at}.{OUTPUT_EXTENSION}")))
    }

    pub fn read_latest(&self, node_id: &str) -> AppResult<Option<CanvasOutput>> {
        read_json(&self.latest_path(node_id))
    }

    pub fn read_latest_value(&self, node_id: &str) -> AppResult<Option<Value>> {
        read_json(&self.latest_path(node_id))
    }

    pub fn write_latest(&self, node_id: &str, output: &CanvasOutput) -> AppResult<()> {
        write_json(&self.latest_path(node_id), output)
    }

    pub fn prune_outputs<'a>(&self, keep: impl IntoIterator<Item = &'a str>) -> AppResult<()> {
        let keep: HashSet<&str> = keep.into_iter().collect();
        let entries = match fs::read_dir(self.dir.join(OUTPUTS_DIR)) {
            Ok(entries) => entries,
            Err(error) if error.kind() == ErrorKind::NotFound => return Ok(()),
            Err(error) => return Err(error.into()),
        };
        for entry in entries {
            let entry = entry?;
            let orphan = entry
                .file_name()
                .to_str()
                .is_some_and(|name| !keep.contains(name));
            if orphan && entry.file_type()?.is_dir() {
                fs::remove_dir_all(entry.path())?;
            }
        }
        Ok(())
    }

    fn graph_path(&self) -> PathBuf {
        self.dir.join(GRAPH_FILE)
    }

    fn outputs_dir(&self, node_id: &str) -> PathBuf {
        self.dir.join(OUTPUTS_DIR).join(node_id)
    }

    fn latest_path(&self, node_id: &str) -> PathBuf {
        self.outputs_dir(node_id).join(LATEST_FILE)
    }
}
