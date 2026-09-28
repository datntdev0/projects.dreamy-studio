use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::preproduction::scripting::review::block_template;
use crate::mcp::tools::ToolOutput;
use serde_json::Map;
use serde_json::Value;

pub(in crate::mcp::tools) fn required_int(args: &Value, key: &str) -> Result<i64, String> {
    optional_int(args, key)?.ok_or_else(|| format!("missing integer argument '{key}'"))
}

pub(in crate::mcp::tools) fn required_str(args: &Value, key: &str) -> Result<String, String> {
    optional_str(args, key)?.ok_or_else(|| format!("missing string argument '{key}'"))
}

pub(in crate::mcp::tools) fn optional_str(
    args: &Value,
    key: &str,
) -> Result<Option<String>, String> {
    match args.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(value) => value
            .as_str()
            .map(|text| Some(text.to_string()))
            .ok_or_else(|| format!("argument '{key}' must be a string")),
    }
}

pub(in crate::mcp::tools) fn optional_int(args: &Value, key: &str) -> Result<Option<i64>, String> {
    match args.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(value) => value
            .as_i64()
            .map(Some)
            .ok_or_else(|| format!("argument '{key}' must be an integer")),
    }
}

pub(in crate::mcp::tools) fn output(value: Value, label: String) -> ToolOutput {
    ToolOutput {
        text: value.to_string(),
        label,
        effects: Vec::new(),
    }
}

pub(in crate::mcp::tools) fn required_blocks(
    args: &Value,
    key: &str,
) -> Result<Vec<ScriptBlock>, String> {
    let items = args
        .get(key)
        .and_then(Value::as_array)
        .ok_or_else(|| format!("missing array argument '{key}'"))?;
    let template = block_value(&block_template())?;
    items
        .iter()
        .enumerate()
        .map(|(index, item)| {
            parse_block(&template, item).map_err(|error| format!("{key}[{index}]: {error}"))
        })
        .collect()
}

pub(in crate::mcp::tools) fn block_value(
    block: &ScriptBlock,
) -> Result<Map<String, Value>, String> {
    match serde_json::to_value(block).map_err(|error| error.to_string())? {
        Value::Object(fields) => Ok(fields),
        _ => Err("a block must serialize to an object".to_string()),
    }
}

fn parse_block(template: &Map<String, Value>, item: &Value) -> Result<ScriptBlock, String> {
    let fields = item
        .as_object()
        .ok_or_else(|| "a block must be an object".to_string())?;
    let mut merged = template.clone();
    for (field, value) in fields.iter().filter(|(_, value)| !value.is_null()) {
        merged.insert(field.clone(), value.clone());
    }
    serde_json::from_value(Value::Object(merged)).map_err(|error| error.to_string())
}
