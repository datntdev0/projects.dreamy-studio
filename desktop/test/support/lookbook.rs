use serde_json::Value;
use serde_json::json;
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::path::PathBuf;

use crate::features::novel::knowledge::models::WireKnowledge;
use crate::features::pipeline::jobs::lookbook::batch::Batch;
use crate::features::pipeline::jobs::lookbook::batch::BatchChapter;
use crate::features::pipeline::jobs::script::source::ChapterSource;
use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use crate::testing::host::CommandHost;
use crate::testing::projects::create_project;
use crate::testing::projects::project_id_of;

const SOURCE_LANG: &str = "zh";

pub fn batch_of(chapters: &[(&str, i64)], knowledge_ids: &[&str]) -> Batch {
    let items: Vec<Value> = knowledge_ids.iter().map(|id| entity_json(id)).collect();
    let knowledge: WireKnowledge = serde_json::from_value(json!({
        "lang": SOURCE_LANG,
        "ontology": { "version": 1, "yaml": "", "types": [], "predicates": [], "rules": [] },
        "items": items,
        "analyzed": {},
    }))
    .unwrap();
    Batch {
        chapters: chapters
            .iter()
            .map(|(id, seq)| chapter_of(id, *seq))
            .collect(),
        knowledge,
        world: String::new(),
        sequence: chapters
            .iter()
            .map(|(id, seq)| ((*id).to_string(), *seq))
            .collect::<HashMap<_, _>>(),
    }
}

pub fn book_json(entries: Vec<Value>) -> Value {
    json!({ "engine": "codex", "groups": [], "entries": entries, "seq": 0 })
}

pub fn entry_json(id: &str, kind: &str, variants: Vec<Value>) -> Value {
    json!({ "id": id, "kind": kind, "name": id, "variants": variants })
}

pub fn entry_of(
    id: &str,
    name: &str,
    kind: LookbookKind,
    variants: Vec<LookbookVariant>,
) -> LookbookEntry {
    LookbookEntry {
        id: id.to_string(),
        kind,
        name: name.to_string(),
        description: format!("{name} description"),
        variants,
        ..LookbookEntry::default()
    }
}

pub fn get_book(host: &CommandHost, project_id: i64) -> Value {
    host.invoke("lookbook_get", json!({ "projectId": project_id }))
        .unwrap()
}

pub fn import_file(
    host: &CommandHost,
    project_id: i64,
    ids: (&str, &str),
    path: &Path,
) -> Result<Value, Value> {
    import_with(
        host,
        project_id,
        ids,
        json!({ "kind": "file", "path": path.to_string_lossy() }),
    )
}

pub fn import_library(
    host: &CommandHost,
    project_id: i64,
    ids: (&str, &str),
    image_id: i64,
) -> Result<Value, Value> {
    import_with(
        host,
        project_id,
        ids,
        json!({ "kind": "library", "imageId": image_id }),
    )
}

pub fn lookbook_dir(folder: &Path, project_id: i64) -> PathBuf {
    folder
        .join("projects")
        .join(project_id.to_string())
        .join("lookbook")
}

pub fn lookbook_project(host: &CommandHost) -> i64 {
    project_id_of(&create_project(host, "Looks"))
}

pub fn read_book_file(folder: &Path, project_id: i64) -> Value {
    let path = lookbook_dir(folder, project_id).join("lookbook.json");
    serde_json::from_slice(&fs::read(path).unwrap()).unwrap()
}

pub fn save_book(host: &CommandHost, project_id: i64, book: Value) -> Result<Value, Value> {
    host.invoke(
        "lookbook_save",
        json!({ "projectId": project_id, "book": book }),
    )
}

pub fn stored_images(folder: &Path, project_id: i64, ids: (&str, &str)) -> Vec<PathBuf> {
    let dir = lookbook_dir(folder, project_id)
        .join("images")
        .join(ids.0)
        .join(ids.1);
    match fs::read_dir(dir) {
        Ok(entries) => entries.map(|entry| entry.unwrap().path()).collect(),
        Err(_) => Vec::new(),
    }
}

pub fn variant_json(id: &str, base: bool, versions: usize) -> Value {
    json!({
        "id": id,
        "name": id,
        "base": base,
        "versions": version_list(versions),
    })
}

pub fn variant_of(id: &str, base: bool, versions: usize) -> LookbookVariant {
    serde_json::from_value(variant_json(id, base, versions)).unwrap()
}

pub fn book_of(entries: Vec<LookbookEntry>) -> LookbookBook {
    LookbookBook {
        entries,
        ..LookbookBook::default()
    }
}

fn chapter_of(id: &str, seq: i64) -> BatchChapter {
    BatchChapter {
        id: id.to_string(),
        seq,
        source: ChapterSource {
            title: format!("Chapter {seq}"),
            lang: SOURCE_LANG.to_string(),
            paragraphs: vec![format!("text of chapter {seq}")],
        },
    }
}

fn entity_json(id: &str) -> Value {
    json!({
        "kind": "entity",
        "id": id,
        "type": "character",
        "name": id,
        "titles": [],
        "aliases": [],
        "ev": [],
        "stale": [],
    })
}

fn import_with(
    host: &CommandHost,
    project_id: i64,
    ids: (&str, &str),
    source: Value,
) -> Result<Value, Value> {
    host.invoke(
        "lookbook_import",
        json!({
            "request": {
                "projectId": project_id,
                "entryId": ids.0,
                "variantId": ids.1,
                "source": source,
            }
        }),
    )
}

fn version_list(count: usize) -> Vec<Value> {
    (1..=count)
        .map(|no| json!({ "no": no, "path": format!("images/{no}.png"), "source": "generated" }))
        .collect()
}
