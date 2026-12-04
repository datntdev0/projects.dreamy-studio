use crate::features::project::models::ProjectSummary;
use crate::mcp::sources::NovelSource;
use crate::mcp::sources::Sources;
use crate::mcp::tools::ToolContext;
use crate::mcp::tools::ToolOutput;
use crate::mcp::tools::helpers::args::output;
use crate::mcp::tools::helpers::args::required_int;
use crate::mcp::tools::helpers::scope::allowed;
use crate::mcp::tools::helpers::scope::find_project;
use crate::mcp::tools::helpers::scope::project_limit;
use serde_json::Value;
use serde_json::json;

pub(super) fn list_project(ctx: &ToolContext, sources: &Sources) -> Result<ToolOutput, String> {
    let limit = project_limit(ctx)?;
    let items: Vec<Value> = sources
        .projects
        .list()?
        .iter()
        .filter(|project| allowed(limit, project.id))
        .map(project_json)
        .collect();
    let label = format!("list_project() → {} project", items.len());
    Ok(output(Value::Array(items), label))
}

pub(super) fn read_project(
    args: &Value,
    ctx: &ToolContext,
    sources: &Sources,
) -> Result<ToolOutput, String> {
    let project = project_of(args, ctx, sources)?;
    let chapters = sources.details.chapters(project.id)?;
    let modules: Vec<Value> = sources
        .details
        .modules(project.id)?
        .iter()
        .map(|module| {
            json!({
                "id": module.id,
                "state": module.state,
                "done": module.done,
                "total": module.total,
                "note": module.note,
            })
        })
        .collect();
    let chapter_rows: Vec<Value> = chapters
        .iter()
        .map(|chapter| {
            json!({
                "chapterId": chapter.id,
                "chapter": chapter.seq,
                "title": chapter.title,
            })
        })
        .collect();
    let label = format!(
        "read_project(project {}) → {} chương",
        project.id,
        chapter_rows.len()
    );
    let mut value = project_json(&project);
    value["srcKind"] = json!(project.src_kind);
    value["srcLang"] = json!(project.src_lang);
    value["novel"] = linked_novel_json(&project, sources.novels.as_ref())?;
    value["moduleStates"] = Value::Array(modules);
    value["chapters"] = Value::Array(chapter_rows);
    Ok(output(value, label))
}

fn project_of(
    args: &Value,
    ctx: &ToolContext,
    sources: &Sources,
) -> Result<ProjectSummary, String> {
    let project_id = required_int(args, "projectId")?;
    find_project(ctx, sources.projects.as_ref(), project_id)
}

fn project_json(project: &ProjectSummary) -> Value {
    json!({
        "projectId": project.id,
        "name": project.name,
        "template": project.template,
        "description": project.description,
        "novelId": project.novel_id,
        "archived": project.archived,
        "modules": project.modules,
        "updatedAt": project.updated_at,
    })
}

fn linked_novel_json(project: &ProjectSummary, novels: &dyn NovelSource) -> Result<Value, String> {
    let Some(novel_id) = project.novel_id else {
        return Ok(Value::Null);
    };
    let found = novels
        .list()?
        .into_iter()
        .find(|novel| novel.id == novel_id);
    Ok(match found {
        Some(novel) => json!({
            "novelId": novel.id,
            "title": novel.title,
            "name": novel.name,
            "lang": novel.lang,
        }),
        None => json!({ "novelId": novel_id, "missing": true }),
    })
}

pub(super) fn definitions() -> Vec<Value> {
    vec![json!({
        "name": "read_project",
        "description": "List the projects, or read one project's metadata, linked novel, module progress and chapters.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "projectId": { "type": "integer", "description": "Leave out to list the projects." }
            },
            "additionalProperties": false
        }
    })]
}
