use crate::features::preproduction::scripting::diff::ScriptingProposal;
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

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ToolEffect {
    Proposal(ScriptingProposal),
}

pub trait CallSink: Send + Sync {
    fn record(&self, label: String);

    fn effect(&self, _effect: ToolEffect) {}
}

pub trait SourceProvider: Send + Sync {
    fn open(&self, grant: &Grant) -> Result<Sources, String>;
}
