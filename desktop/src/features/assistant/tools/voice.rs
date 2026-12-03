use crate::features::assistant::sources::Sources;
use crate::features::assistant::tools::ToolOutput;
use crate::features::assistant::tools::args::output;
use crate::features::library::models::LibraryVoice;
use serde_json::Value;
use serde_json::json;

pub(super) fn definitions() -> Vec<Value> {
    vec![json!({
        "name": "list_voice",
        "description": "List the voices of the voice library that an audiobook can use: id, name, gender, language, engine, engine kind (local or cloud) and source. It does not tell whether the engine is installed on this computer. Never invent a voice id.",
        "inputSchema": {
            "type": "object",
            "properties": {},
            "additionalProperties": false
        }
    })]
}

pub(super) fn list_voice(sources: &Sources) -> Result<ToolOutput, String> {
    let voices: Vec<Value> = sources.voices.list()?.iter().map(voice_json).collect();
    let label = format!("list_voice() → {} giọng", voices.len());
    Ok(output(Value::Array(voices), label))
}

fn voice_json(voice: &LibraryVoice) -> Value {
    json!({
        "voiceId": voice.id,
        "name": voice.name,
        "gender": voice.gender.as_str(),
        "language": voice.language,
        "engine": voice.engine,
        "engineKind": voice.engine_kind.as_str(),
        "source": voice.source.as_str(),
    })
}
