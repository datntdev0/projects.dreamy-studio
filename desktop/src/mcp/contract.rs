use crate::mcp::grants::Grant;
use crate::mcp::sources::Sources;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum McpScopeKind {
    Workspace,
    Novel,
    Project,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct McpScope {
    pub kind: McpScopeKind,
    pub novel_id: Option<i64>,
    pub project_id: Option<i64>,
}

pub trait CallSink: Send + Sync {
    fn record(&self, label: String);
}

pub trait SourceProvider: Send + Sync {
    fn open(&self, grant: &Grant) -> Result<Sources, String>;
}
