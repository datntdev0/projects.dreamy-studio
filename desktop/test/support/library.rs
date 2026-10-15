use image::DynamicImage;
use image::ImageFormat;
use image::RgbaImage;
use serde_json::Value;
use serde_json::json;
use std::fs;
use std::fs::File;
use std::io::Cursor;
use std::path::PathBuf;
use tauri::Manager;

use crate::features::library::pronunciations::PronunciationRule;
use crate::features::library::pronunciations::Spoken;
use crate::features::library::pronunciations::apply;
use crate::features::library::service::LibraryService;
use crate::features::workspace::sessions::WorkspaceSessions;
use crate::testing::host::CALLER_LABEL;
use crate::testing::host::CommandHost;

const WAV_SAMPLE_RATE: u32 = 8000;
const WAV_SAMPLES: u32 = 800;

pub fn assign_collection(host: &CommandHost, command: &str, id: i64, collection_id: i64) -> Value {
    host.invoke(
        command,
        json!({ "id": id, "patch": { "collectionId": collection_id } }),
    )
    .unwrap()
}

pub fn collection_id_of(collection: &Value) -> i64 {
    collection["id"].as_i64().unwrap()
}

pub fn create_collection(host: &CommandHost, name: &str) -> Value {
    host.invoke(
        "library_collection_create",
        json!({ "input": { "name": name } }),
    )
    .unwrap()
}

pub fn create_prompt(host: &CommandHost, name: &str, tags: &[&str]) -> Value {
    host.invoke(
        "library_prompt_create",
        json!({ "input": prompt_input(name, "A calm forest at dawn", tags) }),
    )
    .unwrap()
}

pub fn create_voice(host: &CommandHost, name: &str) -> Value {
    host.invoke(
        "library_voice_create",
        json!({ "input": preset_voice_input(name) }),
    )
    .unwrap()
}

pub fn id_of(value: &Value) -> i64 {
    value["id"].as_i64().unwrap()
}

pub fn names_of(items: &Value) -> Vec<String> {
    items
        .as_array()
        .unwrap()
        .iter()
        .map(|item| item["name"].as_str().unwrap().to_string())
        .collect()
}

pub fn png_bytes(width: u32, height: u32) -> Vec<u8> {
    let mut encoded = Cursor::new(Vec::new());
    DynamicImage::ImageRgba8(RgbaImage::new(width, height))
        .write_to(&mut encoded, ImageFormat::Png)
        .unwrap();
    encoded.into_inner()
}

pub fn preset_voice_input(name: &str) -> Value {
    json!({
        "name": name,
        "engine": "local-engine",
        "engineKind": "local",
        "source": "preset",
        "language": "en",
        "gender": "female",
        "preset": "narrator",
    })
}

pub fn prompt_input(name: &str, text: &str, tags: &[&str]) -> Value {
    json!({
        "name": name,
        "kind": "general",
        "text": text,
        "tags": tags,
        "rights": "own",
    })
}

pub fn pronunciation_rules(host: &CommandHost, voice_id: i64) -> Vec<PronunciationRule> {
    let app = host.handle();
    let session = app.state::<WorkspaceSessions>().of(CALLER_LABEL);
    app.state::<LibraryService>()
        .open(&session)
        .unwrap()
        .pronunciation_rules(voice_id)
        .unwrap()
}

pub fn speak(host: &CommandHost, voice_id: i64, text: &str) -> Spoken {
    apply(text, &pronunciation_rules(host, voice_id))
}

pub fn tags_of(asset: &Value) -> Vec<String> {
    asset["tags"]
        .as_array()
        .unwrap()
        .iter()
        .map(|tag| tag.as_str().unwrap().to_string())
        .collect()
}

pub fn upload_image(host: &CommandHost, name: &str, input: Value) -> Result<Value, Value> {
    let path = write_asset(host, name, &png_bytes(4, 3));
    host.invoke(
        "library_image_upload",
        json!({ "path": path.to_string_lossy(), "input": input }),
    )
}

pub fn upload_input(collection_id: Option<i64>, tags: &[&str]) -> Value {
    json!({ "collectionId": collection_id, "tags": tags, "rights": "own" })
}

pub fn wav_bytes() -> Vec<u8> {
    let data_size = WAV_SAMPLES * 2;
    let mut wav = Vec::new();
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&(36 + data_size).to_le_bytes());
    wav.extend_from_slice(b"WAVEfmt ");
    wav.extend_from_slice(&16_u32.to_le_bytes());
    wav.extend_from_slice(&1_u16.to_le_bytes());
    wav.extend_from_slice(&1_u16.to_le_bytes());
    wav.extend_from_slice(&WAV_SAMPLE_RATE.to_le_bytes());
    wav.extend_from_slice(&(WAV_SAMPLE_RATE * 2).to_le_bytes());
    wav.extend_from_slice(&2_u16.to_le_bytes());
    wav.extend_from_slice(&16_u16.to_le_bytes());
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&data_size.to_le_bytes());
    for index in 0..WAV_SAMPLES {
        let sample = if index % 2 == 0 { 8000_i16 } else { -8000_i16 };
        wav.extend_from_slice(&sample.to_le_bytes());
    }
    wav
}

pub fn write_asset(host: &CommandHost, name: &str, bytes: &[u8]) -> PathBuf {
    let folder = host.root().join("assets");
    fs::create_dir_all(&folder).unwrap();
    let path = folder.join(name);
    fs::write(&path, bytes).unwrap();
    path
}

pub fn write_sparse_asset(host: &CommandHost, name: &str, size: u64) -> PathBuf {
    let path = write_asset(host, name, &[]);
    File::options()
        .write(true)
        .open(&path)
        .unwrap()
        .set_len(size)
        .unwrap();
    path
}
