use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde_json::Value;
use serde_json::json;
use std::path::Path;
use std::path::PathBuf;

const CODEX_IMAGE_ARG: &str = "--image=";
const CLAUDE_STREAM_ARGS: [&str; 2] = ["--input-format", "stream-json"];
const DEFAULT_MEDIA_TYPE: &str = "image/png";

pub(crate) fn image_args(cli: &str, images: &[PathBuf]) -> Vec<String> {
    if images.is_empty() {
        return Vec::new();
    }
    match cli {
        "codex" => vec![format!("{CODEX_IMAGE_ARG}{}", joined_paths(images))],
        "claude" => CLAUDE_STREAM_ARGS.iter().map(ToString::to_string).collect(),
        _ => Vec::new(),
    }
}

pub(crate) fn stdin_of(cli: &str, prompt: String, images: &[PathBuf]) -> Result<String, String> {
    if cli != "claude" || images.is_empty() {
        return Ok(prompt);
    }
    let mut content = images
        .iter()
        .map(|path| image_block(path))
        .collect::<Result<Vec<Value>, String>>()?;
    content.push(json!({ "type": "text", "text": prompt }));
    let message = json!({
        "type": "user",
        "message": { "role": "user", "content": content },
    });
    Ok(format!("{message}\n"))
}

fn joined_paths(images: &[PathBuf]) -> String {
    images
        .iter()
        .map(|path| path.to_string_lossy().into_owned())
        .collect::<Vec<String>>()
        .join(",")
}

fn image_block(path: &Path) -> Result<Value, String> {
    let bytes = std::fs::read(path)
        .map_err(|error| format!("Could not read image {}: {error}", path.display()))?;
    Ok(json!({
        "type": "image",
        "source": {
            "type": "base64",
            "media_type": media_type(path),
            "data": STANDARD.encode(bytes),
        },
    }))
}

fn media_type(path: &Path) -> &'static str {
    let extension = path
        .extension()
        .map(|value| value.to_string_lossy().to_ascii_lowercase());
    match extension.as_deref() {
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        _ => DEFAULT_MEDIA_TYPE,
    }
}
