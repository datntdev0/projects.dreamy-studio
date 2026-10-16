use crate::mcp::contract::McpScope;
use crate::mcp::contract::ToolEffect;
use crate::mcp::sources::Sources;
use serde_json::Value;

mod helpers;
mod novel;
mod project;
mod project_lookbook;
mod project_scripting;
mod project_storybook;

pub struct Toolset {
    pub name: &'static str,
    pub title: &'static str,
    pub summary: &'static str,
    pub guide: &'static str,
    tools: &'static [&'static str],
    definitions: fn() -> Vec<Value>,
}

pub const NOVEL_TOOLSET: Toolset = Toolset {
    name: "novel",
    title: "Dreamy novel tools",
    summary: "Novels: list and metadata, chapter text in the source language or a translation, full-text search, and the knowledge base.",
    guide: include_str!("skills/novel.md"),
    tools: &[
        "list_novel",
        "read_novel",
        "read_novel_chapter",
        "read_novel_knowledge",
        "search_novel",
    ],
    definitions: novel::definitions,
};

pub const PROJECT_TOOLSET: Toolset = Toolset {
    name: "project",
    title: "Dreamy project tools",
    summary: "Projects: list and metadata, the linked novel, module progress and the chapters the project works from.",
    guide: include_str!("skills/project.md"),
    tools: &["list_project", "read_project"],
    definitions: project::definitions,
};

pub const PROJECT_SCRIPTING_TOOLSET: Toolset = Toolset {
    name: "project-scripting",
    title: "Dreamy project scripting tools",
    summary: "Project scripts: read units and blocks, and propose a change as a reviewed diff the user accepts or rejects.",
    guide: include_str!("skills/project-scripting.md"),
    tools: &["read_project_scripting", "diff_project_scripting"],
    definitions: project_scripting::definitions,
};

pub const PROJECT_LOOKBOOK_TOOLSET: Toolset = Toolset {
    name: "project-lookbook",
    title: "Dreamy project lookbook tools",
    summary: "Project lookbooks: read entries and variants, and propose new descriptions, variants and entries as a reviewed diff the user accepts or rejects.",
    guide: include_str!("skills/project-lookbook.md"),
    tools: &["read_project_lookbook", "diff_project_lookbook"],
    definitions: project_lookbook::definitions,
};

pub const PROJECT_STORYBOOK_TOOLSET: Toolset = Toolset {
    name: "project-storybook",
    title: "Dreamy project storybook tools",
    summary: "Project storybooks: read the voiced blocks and beat sheet of a unit, and propose a new beat sheet as a reviewed diff the user accepts or rejects.",
    guide: include_str!("skills/project-storybook.md"),
    tools: &["read_project_storybook", "diff_project_storybook"],
    definitions: project_storybook::definitions,
};

pub struct ToolContext<'a> {
    pub scope: &'a McpScope,
    pub linked_novel: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ToolOutput {
    pub text: String,
    pub label: String,
    pub effects: Vec<ToolEffect>,
}

const TOOLSETS: [&Toolset; 5] = [
    &NOVEL_TOOLSET,
    &PROJECT_TOOLSET,
    &PROJECT_SCRIPTING_TOOLSET,
    &PROJECT_LOOKBOOK_TOOLSET,
    &PROJECT_STORYBOOK_TOOLSET,
];

pub fn toolsets(scope: &McpScope) -> Vec<&'static Toolset> {
    if helpers::scope::offers_project_tools(scope.kind) {
        TOOLSETS.to_vec()
    } else {
        vec![&NOVEL_TOOLSET]
    }
}

pub fn definitions(scope: &McpScope) -> Value {
    Value::Array(
        toolsets(scope)
            .into_iter()
            .flat_map(|toolset| (toolset.definitions)())
            .collect(),
    )
}

pub fn call(
    name: &str,
    args: &Value,
    ctx: &ToolContext,
    sources: &Sources,
) -> Result<ToolOutput, String> {
    let handler = helpers::route::handler(name, args);
    if !includes(&TOOLSETS, handler) {
        return Err(format!("unknown tool '{name}'"));
    }
    if !includes(&toolsets(ctx.scope), handler) {
        return Err(format!("tool '{name}' is not available in this scope"));
    }
    match handler {
        "list_novel" => novel::list_novel(ctx, sources),
        "read_novel" => novel::read_novel(args, ctx, sources),
        "read_novel_chapter" => novel::read_novel_chapter(args, ctx, sources),
        "read_novel_knowledge" => novel::read_novel_knowledge(args, ctx, sources),
        "search_novel" => novel::search_novel(args, ctx, sources),
        "list_project" => project::list_project(ctx, sources),
        "read_project" => project::read_project(args, ctx, sources),
        "read_project_scripting" => project_scripting::read_project_scripting(args, ctx, sources),
        "diff_project_scripting" => project_scripting::diff_project_scripting(args, ctx, sources),
        "read_project_lookbook" => project_lookbook::read_project_lookbook(args, ctx, sources),
        "diff_project_lookbook" => project_lookbook::diff_project_lookbook(args, ctx, sources),
        "read_project_storybook" => project_storybook::read_project_storybook(args, ctx, sources),
        "diff_project_storybook" => project_storybook::diff_project_storybook(args, ctx, sources),
        other => Err(format!("unknown tool '{other}'")),
    }
}

fn includes(toolsets: &[&Toolset], handler: &str) -> bool {
    toolsets
        .iter()
        .any(|toolset| toolset.tools.contains(&handler))
}

#[cfg(test)]
#[path = "../../test/mcp/tools.test.rs"]
mod tests;
