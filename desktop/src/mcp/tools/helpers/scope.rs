use crate::features::novel::models::ChapterRow;
use crate::features::novel::models::NovelSummary;
use crate::features::project::models::ProjectSummary;
use crate::mcp::contract::McpScopeKind;
use crate::mcp::sources::NovelSource;
use crate::mcp::sources::ProjectSource;
use crate::mcp::tools::ToolContext;

pub(in crate::mcp::tools) fn chapter_by_seq(
    source: &dyn NovelSource,
    novel_id: i64,
    seq: i64,
) -> Result<ChapterRow, String> {
    source
        .chapters(novel_id)?
        .into_iter()
        .find(|row| row.seq == seq)
        .ok_or_else(|| format!("chapter {seq} not found in novel {novel_id}"))
}

pub(in crate::mcp::tools) fn novel_limit(ctx: &ToolContext) -> Result<Option<i64>, String> {
    match ctx.scope.kind {
        McpScopeKind::Workspace => Ok(None),
        McpScopeKind::Novel => Ok(ctx.scope.novel_id),
        McpScopeKind::Project => ctx
            .linked_novel
            .map(Some)
            .ok_or_else(|| "the project has no linked novel".to_string()),
    }
}

pub(in crate::mcp::tools) fn allowed(limit: Option<i64>, novel_id: i64) -> bool {
    limit.is_none_or(|id| id == novel_id)
}

pub(in crate::mcp::tools) fn find_novel(
    ctx: &ToolContext,
    source: &dyn NovelSource,
    novel_id: i64,
) -> Result<NovelSummary, String> {
    if !allowed(novel_limit(ctx)?, novel_id) {
        return Err(format!("novel {novel_id} is outside the current scope"));
    }
    source
        .list()?
        .into_iter()
        .find(|novel| novel.id == novel_id)
        .ok_or_else(|| format!("novel {novel_id} not found"))
}

pub(in crate::mcp::tools) fn project_limit(ctx: &ToolContext) -> Result<Option<i64>, String> {
    match ctx.scope.kind {
        McpScopeKind::Project => ctx
            .scope
            .project_id
            .map(Some)
            .ok_or_else(|| "the project scope has no project id".to_string()),
        McpScopeKind::Workspace | McpScopeKind::Novel => Ok(None),
    }
}

pub(in crate::mcp::tools) fn find_project(
    ctx: &ToolContext,
    source: &dyn ProjectSource,
    project_id: i64,
) -> Result<ProjectSummary, String> {
    if !allowed(project_limit(ctx)?, project_id) {
        return Err(format!("project {project_id} is outside the current scope"));
    }
    source
        .get(project_id)?
        .ok_or_else(|| format!("project {project_id} not found"))
}

pub(in crate::mcp::tools) fn offers_project_tools(kind: McpScopeKind) -> bool {
    kind != McpScopeKind::Novel
}
