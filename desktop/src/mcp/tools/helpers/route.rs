use serde_json::Value;

pub(in crate::mcp::tools) fn handler<'a>(name: &'a str, args: &Value) -> &'a str {
    match name {
        "read_novel" => when_present(args, "novelId", "read_novel", "list_novel"),
        "read_project" => when_present(args, "projectId", "read_project", "list_project"),
        other => other,
    }
}

fn when_present(
    args: &Value,
    key: &str,
    with_key: &'static str,
    without_key: &'static str,
) -> &'static str {
    if args.get(key).is_some_and(|value| !value.is_null()) {
        with_key
    } else {
        without_key
    }
}
