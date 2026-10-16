use crate::features::preproduction::lookbook::diff::LookbookProposal;
use crate::features::preproduction::scripting::diff::ScriptingProposal;
use crate::features::production::storybook::diff::StorybookProposal;
use crate::mcp::grants::Grant;
use crate::mcp::sources::Sources;
use serde::Deserialize;
use serde::Serialize;

pub const SCRIPTING_KIND: &str = "scripting";
pub const LOOKBOOK_KIND: &str = "lookbook";
pub const STORYBOOK_KIND: &str = "storybook";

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

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ActionProposal {
    Scripting(ScriptingProposal),
    Lookbook(LookbookProposal),
    Storybook(StorybookProposal),
}

impl ActionProposal {
    pub fn kind(&self) -> &'static str {
        match self {
            ActionProposal::Scripting(_) => SCRIPTING_KIND,
            ActionProposal::Lookbook(_) => LOOKBOOK_KIND,
            ActionProposal::Storybook(_) => STORYBOOK_KIND,
        }
    }

    pub fn project_id(&self) -> i64 {
        match self {
            ActionProposal::Scripting(proposal) => proposal.project_id,
            ActionProposal::Lookbook(proposal) => proposal.project_id,
            ActionProposal::Storybook(proposal) => proposal.project_id,
        }
    }

    pub fn target_id(&self) -> &str {
        match self {
            ActionProposal::Scripting(proposal) => &proposal.unit_id,
            ActionProposal::Lookbook(proposal) => &proposal.entry_id,
            ActionProposal::Storybook(proposal) => &proposal.unit_id,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ToolEffect {
    Proposal(ActionProposal),
}

pub trait CallSink: Send + Sync {
    fn record(&self, label: String);

    fn effect(&self, _effect: ToolEffect) {}
}

pub trait SourceProvider: Send + Sync {
    fn open(&self, grant: &Grant) -> Result<Sources, String>;
}
