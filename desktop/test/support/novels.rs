use serde_json::Value;
use serde_json::json;
use std::fs;
use std::path::Path;
use std::path::PathBuf;

use crate::testing::files::digest_of;
use crate::testing::files::zip_bytes;
use crate::testing::host::CommandHost;

pub struct Translation {
    pub content: &'static str,
    pub dir: &'static str,
    pub language: &'static str,
    pub title: &'static str,
}

pub type Entries = Vec<(String, Vec<u8>)>;

pub const CHAPTER_CONTENT: &str = "这是第一章的内容";
pub const CHAPTER_TITLE: &str = "这是第一章";
pub const NOVEL_NAME: &str = "This is the name of novel";
pub const NOVEL_TITLE: &str = "这是小说的名字";

pub const ENGLISH: Translation = Translation {
    content: "this is chapter 1 content",
    dir: "en",
    language: "EN",
    title: "This is chapter 1",
};
pub const VIETNAMESE: Translation = Translation {
    content: "đây là nội dung chương 1",
    dir: "vi",
    language: "VI",
    title: "Đây là chương 1",
};
pub const TRANSLATIONS: [&Translation; 2] = [&ENGLISH, &VIETNAMESE];

pub fn chapter_entries(chapters: &[(&str, &str)]) -> Entries {
    let mut entries = vec![manifest_entry(chapters)];
    for (index, (_, content)) in chapters.iter().enumerate() {
        entries.push((chapter_file(index), content.as_bytes().to_vec()));
    }
    entries
}

pub fn chapter_file(index: usize) -> String {
    format!("chapters/{:03}.txt", index + 1)
}

pub fn chapter_id_at(chapters: &Value, index: usize) -> String {
    chapters[index]["id"].as_str().unwrap().to_string()
}

pub fn chapters_of(host: &CommandHost, novel_id: i64) -> Value {
    host.invoke("novel_chapters", json!({ "novelId": novel_id }))
        .unwrap()
}

pub fn code_of(result: Result<Value, Value>) -> String {
    result.unwrap_err()["code"].as_str().unwrap().to_string()
}

pub fn import_chapters(host: &CommandHost, chapters: &[(&str, &str)]) -> Value {
    let path = write_package(host, "novel", chapter_entries(chapters));
    import_from(host, &path).unwrap()
}

pub fn import_entries(host: &CommandHost, entries: Entries) -> Result<Value, Value> {
    let path = write_package(host, "novel", entries);
    import_from(host, &path)
}

pub fn import_from(host: &CommandHost, path: &Path) -> Result<Value, Value> {
    host.invoke(
        "novel_package_import",
        json!({ "path": path.to_string_lossy(), "meta": novel_input() }),
    )
}

pub fn import_mockup(host: &CommandHost) -> Value {
    import_chapters(host, &[(CHAPTER_TITLE, CHAPTER_CONTENT)])
}

pub fn import_translated_mockup(host: &CommandHost, chapters: &[(&str, &str)]) -> Value {
    let mut entries = chapter_entries(chapters);
    for translation in TRANSLATIONS {
        entries.push(translation_entry(translation, CHAPTER_CONTENT));
    }
    import_entries(host, entries).unwrap()
}

pub fn manifest_with(manifest: Value) -> (String, Vec<u8>) {
    (
        "manifest.json".to_string(),
        serde_json::to_vec(&manifest).unwrap(),
    )
}

pub fn novel_id_of(summary: &Value) -> i64 {
    summary["id"].as_i64().unwrap()
}

pub fn paragraphs_of(host: &CommandHost, novel_id: i64, chapter_id: &str) -> Value {
    host.invoke(
        "novel_chapter_read",
        json!({ "novelId": novel_id, "chapterId": chapter_id }),
    )
    .unwrap()
}

pub fn translation_entry(translation: &Translation, original: &str) -> (String, Vec<u8>) {
    let chapter = json!({
        "title": translation.title,
        "paragraphs": [{
            "originalHashcheck": digest_of(original.as_bytes()),
            "text": translation.content,
            "note": "",
        }],
    });
    (
        format!("translation/{}/001.json", translation.dir),
        serde_json::to_vec(&chapter).unwrap(),
    )
}

pub fn workspace_host() -> (CommandHost, PathBuf) {
    let host = CommandHost::new(Vec::new());
    let folder = host.enter_workspace();
    (host, folder)
}

pub fn write_package(host: &CommandHost, name: &str, entries: Entries) -> PathBuf {
    let borrowed: Vec<(&str, &[u8])> = entries
        .iter()
        .map(|(entry, body)| (entry.as_str(), body.as_slice()))
        .collect();
    let folder = host.root().join("packages");
    fs::create_dir_all(&folder).unwrap();
    let path = folder.join(format!("{name}.dsnovel"));
    fs::write(&path, zip_bytes(&borrowed)).unwrap();
    path
}

fn manifest_entry(chapters: &[(&str, &str)]) -> (String, Vec<u8>) {
    let listed: Vec<Value> = chapters
        .iter()
        .enumerate()
        .map(|(index, (title, _))| json!({ "file": chapter_file(index), "title": title }))
        .collect();
    manifest_with(json!({
        "formatVersion": 1,
        "title": NOVEL_TITLE,
        "name": NOVEL_NAME,
        "lang": "zh",
        "chapters": listed,
    }))
}

fn novel_input() -> Value {
    json!({
        "title": NOVEL_TITLE,
        "name": NOVEL_NAME,
        "author": "",
        "lang": "ZH",
        "description": "",
        "tags": [],
    })
}
