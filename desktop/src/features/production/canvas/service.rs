use crate::features::production::canvas::files::CanvasFiles;
use crate::features::production::canvas::models::CANVAS_SCHEMA;
use crate::features::production::canvas::models::CanvasFile;
use crate::features::production::canvas::models::CanvasGraph;
use crate::features::production::canvas::rules::require_valid_graph;
use crate::features::preproduction::scripting::files::require_safe_id;
use crate::features::project::service::ProjectWorkspace;
use crate::models::error::AppResult;
use serde_json::Value;

#[derive(Debug, Clone)]
pub struct CanvasWorkspace {
    projects: ProjectWorkspace,
}

impl CanvasWorkspace {
    pub fn new(projects: ProjectWorkspace) -> Self {
        Self { projects }
    }

    pub fn get(&self, project_id: i64) -> AppResult<CanvasGraph> {
        self.projects.with_project(project_id, |_, dir| {
            Ok(CanvasFiles::new(dir)
                .read_graph()?
                .map(|file| file.graph)
                .unwrap_or_default())
        })
    }

    pub fn save(&self, project_id: i64, graph: CanvasGraph) -> AppResult<()> {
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

    pub fn node_result(&self, project_id: i64, node_id: &str) -> AppResult<Option<Value>> {
        require_safe_id("node", node_id)?;
        self.projects.with_project(project_id, |_, dir| {
            CanvasFiles::new(dir).read_latest_value(node_id)
        })
    }
}
