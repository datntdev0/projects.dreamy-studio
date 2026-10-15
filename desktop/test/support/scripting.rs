use serde_json::Value;
use serde_json::json;
use std::fs;
use std::path::Path;
use std::path::PathBuf;
use tauri::Manager;

use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::preproduction::scripting::service::ScriptingWorkspace;
use crate::features::project::service::ProjectService;
use crate::features::workspace::sessions::WorkspaceSessions;
use crate::testing::host::CALLER_LABEL;
use crate::testing::host::CommandHost;
use crate::testing::novels::chapter_id_at;
use crate::testing::novels::chapters_of;
use crate::testing::novels::import_chapters;
use crate::testing::novels::novel_id_of;
use crate::testing::projects::create_project;
use crate::testing::projects::create_project_for;
use crate::testing::projects::project_id_of;

const BLOCK_TYPES: [&str; 5] = ["scene", "narration", "dialogue", "action", "heading"];

pub fn audiobook_script(units: Vec<Value>) -> Value {
    script_with("audiobook", "chapter", false, units)
}

pub fn block_json(id: &str, kind: &str, text: &str, who: &str) -> Value {
    json!({ "id": id, "type": kind, "text": text, "who": who })
}

pub fn block_of(id: &str, kind: &str, text: &str, who: &str) -> ScriptBlock {
    ScriptBlock {
        id: id.to_string(),
        kind: kind.to_string(),
        text: text.to_string(),
        who: who.to_string(),
        ..ScriptBlock::default()
    }
}

pub fn cast_names(cast: &Value) -> Vec<String> {
    cast.as_array()
        .unwrap()
        .iter()
        .map(|member| member["name"].as_str().unwrap().to_string())
        .collect()
}

pub fn chapter_unit(chapter_id: &str, blocks: Value) -> Value {
    json!({ "id": chapter_id, "chapterId": chapter_id, "blocks": blocks })
}

pub fn create_script(host: &CommandHost, project_id: i64, script: Value) -> Value {
    host.invoke(
        "preproduction_scripting_create",
        json!({ "projectId": project_id, "script": script }),
    )
    .unwrap()
}

pub fn film_script(units: Vec<Value>) -> Value {
    script_with("film", "scene", true, units)
}

pub fn free_unit(id: &str, title: &str, blocks: Value, updated: &str) -> Value {
    json!({ "id": id, "title": title, "blocks": blocks, "updated": updated })
}

pub fn get_script(host: &CommandHost, project_id: i64) -> Value {
    host.invoke(
        "preproduction_scripting_get",
        json!({ "projectId": project_id }),
    )
    .unwrap()
}

pub fn ids_of_blocks(unit: &Value) -> Vec<String> {
    unit["blocks"]
        .as_array()
        .unwrap()
        .iter()
        .map(|block| block["id"].as_str().unwrap().to_string())
        .collect()
}

pub fn module_state(host: &CommandHost, project_id: i64, module: &str) -> Value {
    host.invoke("project_modules", json!({ "projectId": project_id }))
        .unwrap()
        .as_array()
        .unwrap()
        .iter()
        .find(|state| state["id"] == module)
        .cloned()
        .unwrap_or(Value::Null)
}

pub fn project_with_chapters(host: &CommandHost, titles: &[&str]) -> (i64, Vec<String>) {
    let chapters: Vec<(&str, &str)> = titles.iter().map(|title| (*title, "content")).collect();
    let novel = import_chapters(host, &chapters);
    let project = create_project_for(host, "Scripted", novel_id_of(&novel));
    let listed = chapters_of(host, novel_id_of(&novel));
    let ids = (0..titles.len())
        .map(|index| chapter_id_at(&listed, index))
        .collect();
    (project_id_of(&project), ids)
}

pub fn read_script_file(folder: &Path, project_id: i64) -> Value {
    let path = scripting_dir(folder, project_id).join("script.json");
    serde_json::from_slice(&fs::read(path).unwrap()).unwrap()
}

pub fn read_unit_file(folder: &Path, project_id: i64, unit_id: &str) -> Option<Value> {
    let path = unit_path(folder, project_id, unit_id);
    fs::read(path)
        .ok()
        .map(|bytes| serde_json::from_slice(&bytes).unwrap())
}

pub fn scripted_project(host: &CommandHost) -> i64 {
    project_id_of(&create_project(host, "Scripted"))
}

pub fn scripting_dir(folder: &Path, project_id: i64) -> PathBuf {
    folder
        .join("projects")
        .join(project_id.to_string())
        .join("scripting")
}

pub fn scripting_of(host: &CommandHost) -> ScriptingWorkspace {
    let handle = host.handle();
    let service = handle.state::<ProjectService>();
    let session = handle.state::<WorkspaceSessions>().of(CALLER_LABEL);
    ScriptingWorkspace::new(service.open(&session).unwrap())
}

pub fn unit_of(script: &Value, unit_id: &str) -> Value {
    script["units"]
        .as_array()
        .unwrap()
        .iter()
        .find(|unit| unit["id"] == unit_id)
        .cloned()
        .unwrap_or(Value::Null)
}

pub fn unit_path(folder: &Path, project_id: i64, unit_id: &str) -> PathBuf {
    scripting_dir(folder, project_id)
        .join("units")
        .join(format!("{unit_id}.json"))
}

fn script_with(preset: &str, unit: &str, free_units: bool, units: Vec<Value>) -> Value {
    json!({
        "cfg": { "preset": preset, "unit": unit, "types": BLOCK_TYPES, "freeUnits": free_units },
        "choose": false,
        "units": units,
        "seq": 0,
        "useq": 0,
    })
}
