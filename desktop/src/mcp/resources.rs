use crate::mcp::contract::McpScope;
use crate::mcp::tools::Toolset;
use crate::mcp::tools::toolsets;
use serde_json::Value;
use serde_json::json;

const SKILL_URI: &str = "dreamy://skills/";
const MARKDOWN: &str = "text/markdown";

pub fn list(scope: &McpScope) -> Value {
    Value::Array(toolsets(scope).into_iter().map(resource_json).collect())
}

pub fn read(scope: &McpScope, uri: &str) -> Option<Value> {
    toolsets(scope)
        .into_iter()
        .find(|toolset| skill_uri(toolset) == uri)
        .map(|toolset| json!([{ "uri": uri, "mimeType": MARKDOWN, "text": toolset.guide }]))
}

fn skill_uri(toolset: &Toolset) -> String {
    format!("{SKILL_URI}{}", toolset.name)
}

fn resource_json(toolset: &Toolset) -> Value {
    json!({
        "uri": skill_uri(toolset),
        "name": toolset.name,
        "title": toolset.title,
        "description": toolset.summary,
        "mimeType": MARKDOWN,
    })
}

#[cfg(test)]
#[path = "../../test/mcp/resources.test.rs"]
mod tests;
