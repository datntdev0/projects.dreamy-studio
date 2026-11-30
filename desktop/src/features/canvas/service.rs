use crate::features::canvas::files::CanvasFiles;
use crate::features::canvas::models::CANVAS_SCHEMA;
use crate::features::canvas::models::CanvasFile;
use crate::features::canvas::models::CanvasGraph;
use crate::features::canvas::rules::require_valid_graph;
use crate::features::project::files::PROJECTS_DIR;
use crate::features::project::models::ProjectResult;
use crate::features::project::service::ProjectWorkspace;
use crate::features::scripting::files::require_safe_id;
use serde_json::Value;
use std::fs;
use std::path::Path;
use std::path::PathBuf;

#[derive(Debug, Clone)]
pub struct CanvasWorkspace {
    projects: ProjectWorkspace,
}

impl CanvasWorkspace {
    pub fn new(projects: ProjectWorkspace) -> Self {
        Self { projects }
    }

    pub fn get(&self, project_id: i64) -> ProjectResult<CanvasGraph> {
        self.projects.with_project(project_id, |_, dir| {
            Ok(CanvasFiles::new(dir)
                .read_graph()?
                .map(|file| file.graph)
                .unwrap_or_default())
        })
    }

    pub fn save(&self, project_id: i64, graph: CanvasGraph) -> ProjectResult<()> {
        require_valid_graph(&graph)?;
        self.projects.with_project(project_id, |_, dir| {
            let files = CanvasFiles::new(dir);
            files.prune_outputs(graph.nodes.iter().map(|node| node.id.as_str()))?;
            files.write_graph(&CanvasFile {
                schema: CANVAS_SCHEMA,
                graph,
            })
        })
    }

    pub fn node_result(&self, project_id: i64, node_id: &str) -> ProjectResult<Option<Value>> {
        require_safe_id("node", node_id)?;
        self.projects.with_project(project_id, |_, dir| {
            CanvasFiles::new(dir).read_latest_value(node_id)
        })
    }

    pub fn project_dir(&self, project_id: i64) -> ProjectResult<PathBuf> {
        self.projects
            .with_project(project_id, |_, dir| Ok(dir.to_path_buf()))
    }

    pub fn dir(&self) -> &Path {
        self.projects.dir()
    }

    pub fn media_file(&self, path: &Path) -> Option<PathBuf> {
        let root = fs::canonicalize(self.projects.dir().join(PROJECTS_DIR)).ok()?;
        let file = fs::canonicalize(path).ok()?;
        (file.starts_with(&root) && file.is_file()).then_some(file)
    }
}
