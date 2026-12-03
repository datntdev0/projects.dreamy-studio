use crate::features::assistant::tools::args::optional_str;
use serde_json::Value;

pub(super) fn handler<'a>(name: &'a str, args: &Value) -> Result<&'a str, String> {
    match name {
        "read_novel" => Ok(when_present(args, "novelId", "read_novel", "list_novel")),
        "read_translation" => translation_reader(args),
        "read_project" => Ok(when_present(
            args,
            "projectId",
            "read_project",
            "list_project",
        )),
        "read_script" => Ok(when_present(
            args,
            "unitId",
            "read_script_unit",
            "read_script",
        )),
        "read_audiobook" => Ok(when_present(
            args,
            "unitId",
            "read_audiobook_unit",
            "read_audiobook",
        )),
        "read_pipeline" => Ok(when_present(
            args,
            "pipelineId",
            "read_pipeline",
            "list_pipeline",
        )),
        other => Ok(other),
    }
}

fn present(args: &Value, key: &str) -> bool {
    args.get(key).is_some_and(|value| !value.is_null())
}

fn when_present(
    args: &Value,
    key: &str,
    with_key: &'static str,
    without_key: &'static str,
) -> &'static str {
    if present(args, key) {
        with_key
    } else {
        without_key
    }
}

fn translation_reader(args: &Value) -> Result<&'static str, String> {
    match optional_str(args, "part")?.as_deref() {
        None | Some("text") => Ok("read_translation"),
        Some("guide") => Ok("read_translation_guide"),
        Some(other) => Err(format!("unsupported part '{other}'; use text or guide")),
    }
}
