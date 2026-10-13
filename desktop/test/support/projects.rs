use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde_json::Value;
use serde_json::json;
use std::time::Duration;

use crate::testing::host::CommandHost;

const JPEG_SIGNATURE: [u8; 4] = [0xff, 0xd8, 0xff, 0xe0];
const TICK: Duration = Duration::from_millis(5);

pub fn create_novel(host: &CommandHost, lang: &str) -> Value {
    host.invoke(
        "novel_create",
        json!({ "input": { "title": "小说", "name": "Novel", "lang": lang } }),
    )
    .unwrap()
}

pub fn create_project(host: &CommandHost, name: &str) -> Value {
    host.invoke("project_create", json!({ "input": project_input(name) }))
        .unwrap()
}

pub fn create_project_for(host: &CommandHost, name: &str, novel_id: i64) -> Value {
    let mut input = project_input(name);
    input["novelId"] = json!(novel_id);
    host.invoke("project_create", json!({ "input": input }))
        .unwrap()
}

pub fn data_url(mime: &str, bytes: &[u8]) -> String {
    format!("data:{mime};base64,{}", STANDARD.encode(bytes))
}

pub fn jpeg_bytes() -> Vec<u8> {
    JPEG_SIGNATURE.to_vec()
}

pub fn list_projects(host: &CommandHost) -> Vec<Value> {
    host.invoke("project_list", json!({}))
        .unwrap()
        .as_array()
        .unwrap()
        .clone()
}

pub fn project_id_of(summary: &Value) -> i64 {
    summary["id"].as_i64().unwrap()
}

pub fn project_input(name: &str) -> Value {
    json!({ "name": name, "template": "audiobook" })
}

pub fn project_named(host: &CommandHost, id: i64) -> Value {
    list_projects(host)
        .into_iter()
        .find(|project| project["id"] == id)
        .unwrap_or(Value::Null)
}

pub fn tick() {
    std::thread::sleep(TICK);
}
