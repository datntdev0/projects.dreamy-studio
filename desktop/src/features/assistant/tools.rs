use crate::features::assistant::models::AssistantScope;
use crate::features::assistant::sources::Sources;
use serde_json::Value;

mod args;
mod audiobook;
mod definitions;
mod knowledge;
mod novel;
mod paging;
mod pipeline;
mod project;
mod route;
mod scope;
mod script;
mod translation;
mod voice;

pub const PROJECT_TOOLS: [&str; 8] = [
    "list_project",
    "read_project",
    "read_script",
    "read_script_unit",
    "search_project",
    "read_audiobook",
    "read_audiobook_unit",
    "list_voice",
];

pub const PIPELINE_TOOLS: [&str; 2] = ["list_pipeline", "read_pipeline"];

pub struct ToolContext<'a> {
    pub scope: &'a AssistantScope,
    pub linked_novel: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ToolOutput {
    pub text: String,
    pub label: String,
}

pub fn definitions(scope: &AssistantScope) -> Value {
    let mut tools = definitions::novel_definitions();
    if scope::offers_project_tools(scope.kind) {
        tools.extend(project::definitions());
        tools.extend(script::definitions());
        tools.extend(audiobook::definitions());
        tools.extend(voice::definitions());
    }
    tools.extend(pipeline::definitions());
    Value::Array(tools)
}

pub fn call(
    name: &str,
    args: &Value,
    ctx: &ToolContext,
    sources: &Sources,
) -> Result<ToolOutput, String> {
    let handler = route::handler(name, args)?;
    if PROJECT_TOOLS.contains(&handler) {
        return call_project_tool(handler, args, ctx, sources);
    }
    if PIPELINE_TOOLS.contains(&handler) {
        return call_pipeline_tool(handler, args, ctx, sources);
    }
    call_novel_tool(handler, args, ctx, sources)
}

fn call_pipeline_tool(
    name: &str,
    args: &Value,
    ctx: &ToolContext,
    sources: &Sources,
) -> Result<ToolOutput, String> {
    match name {
        "list_pipeline" => pipeline::list_pipeline(args, ctx, sources),
        "read_pipeline" => pipeline::read_pipeline(args, ctx, sources),
        other => Err(format!("unknown tool '{other}'")),
    }
}

fn call_project_tool(
    name: &str,
    args: &Value,
    ctx: &ToolContext,
    sources: &Sources,
) -> Result<ToolOutput, String> {
    if !scope::offers_project_tools(ctx.scope.kind) {
        return Err(format!("tool '{name}' is not available in this scope"));
    }
    match name {
        "list_project" => project::list_project(ctx, sources),
        "read_project" => project::read_project(args, ctx, sources),
        "read_script" => script::read_script(args, ctx, sources),
        "read_script_unit" => script::read_script_unit(args, ctx, sources),
        "read_audiobook" => audiobook::read_audiobook(args, ctx, sources),
        "read_audiobook_unit" => audiobook::read_audiobook_unit(args, ctx, sources),
        "search_project" => script::search_project(args, ctx, sources),
        "list_voice" => voice::list_voice(sources),
        other => Err(format!("unknown tool '{other}'")),
    }
}

fn call_novel_tool(
    name: &str,
    args: &Value,
    ctx: &ToolContext,
    sources: &Sources,
) -> Result<ToolOutput, String> {
    let novels = sources.novels.as_ref();
    match name {
        "list_novel" => novel::list_novel(ctx, sources),
        "read_novel" => novel::read_novel(args, ctx, sources),
        "read_novel_chapter" => novel::read_novel_chapter(args, ctx, novels),
        "read_novel_knowledge" => knowledge::read_novel_knowledge(args, ctx, sources),
        "read_translation" => translation::read_translation(args, ctx, sources),
        "read_translation_guide" => translation::read_translation_guide(args, ctx, sources),
        "read_knowledge_issues" => knowledge::read_knowledge_issues(args, ctx, sources),
        other => Err(format!("unknown tool '{other}'")),
    }
}
