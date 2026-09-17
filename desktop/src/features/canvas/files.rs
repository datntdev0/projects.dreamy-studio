use crate::features::canvas::models::CanvasFile;
use crate::features::project::files::read_json;
use crate::features::project::files::write_json;
use crate::features::project::models::ProjectResult;
use std::path::Path;
use std::path::PathBuf;

const CANVAS_DIR: &str = "canvas";
const GRAPH_FILE: &str = "graph.json";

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

    pub fn read_graph(&self) -> ProjectResult<Option<CanvasFile>> {
        read_json(&self.graph_path())
    }

    pub fn write_graph(&self, file: &CanvasFile) -> ProjectResult<()> {
        write_json(&self.graph_path(), file)
    }

    fn graph_path(&self) -> PathBuf {
        self.dir.join(GRAPH_FILE)
    }
}
