use serde_json::Value;
use serde_json::json;
use std::fs;
use std::path::Path;
use std::path::PathBuf;

use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::preproduction::lookbook::models::LookbookSource;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use crate::features::preproduction::lookbook::models::LookbookVersion;
use crate::features::production::storybook::models::Beat;
use crate::features::production::storybook::models::BeatDraft;
use crate::features::production::storybook::timing::BlockTime;
use crate::features::production::storybook::timing::ChapterTiming;
use crate::testing::audiobook::FakeSynthesizer;
use crate::testing::audiobook::NARRATOR;
use crate::testing::audiobook::generate;
use crate::testing::audiobook::segment_request;
use crate::testing::host::CommandHost;
use crate::testing::library::create_voice;
use crate::testing::library::id_of;
use crate::testing::library::png_bytes;
use crate::testing::library::write_asset;
use crate::testing::lookbook::entry_of;
use crate::testing::scripting::audiobook_script;
use crate::testing::scripting::block_json;
use crate::testing::scripting::chapter_unit;
use crate::testing::scripting::create_script;
use crate::testing::scripting::project_with_chapters;

pub const BLOCK_MS: i64 = 100;
pub const GAP_MS: i64 = 600;
pub const INTRO_MS: i64 = 800;
pub const OUTRO_MS: i64 = 1500;

pub struct VoicedChapter {
    pub project_id: i64,
    pub unit_id: String,
    pub block_ids: Vec<String>,
}

impl VoicedChapter {
    pub fn block(&self, index: usize) -> &str {
        &self.block_ids[index]
    }
}

pub fn beat_at(no: u32, from: &str, to: &str) -> Beat {
    Beat {
        no,
        from: from.to_string(),
        to: to.to_string(),
        ..Beat::default()
    }
}

pub fn beat_draft(from: &str, to: &str) -> BeatDraft {
    BeatDraft {
        from: from.to_string(),
        to: to.to_string(),
        shot: "wide".to_string(),
        prompt: format!("frame {from}-{to}"),
        ..BeatDraft::default()
    }
}

pub fn block_start(index: usize) -> i64 {
    INTRO_MS + index as i64 * (BLOCK_MS + GAP_MS)
}

pub fn chapter_total(count: usize) -> i64 {
    let count = count as i64;
    INTRO_MS + count * BLOCK_MS + (count - 1) * GAP_MS + OUTRO_MS
}

pub fn chapter_of(host: &CommandHost, chapter: &VoicedChapter) -> Value {
    get_storybook(host, chapter.project_id)["chapters"]
        .as_array()
        .unwrap()
        .iter()
        .find(|candidate| candidate["id"] == chapter.unit_id.as_str())
        .cloned()
        .unwrap_or(Value::Null)
}

pub fn clear_image(
    host: &CommandHost,
    chapter: &VoicedChapter,
    beat_no: u32,
) -> Result<Value, Value> {
    host.invoke(
        "production_storybook_clear",
        json!({
            "projectId": chapter.project_id,
            "chapterId": chapter.unit_id,
            "beatNo": beat_no,
        }),
    )
}

pub fn delete_storybook(host: &CommandHost, project_id: i64) -> Result<Value, Value> {
    host.invoke(
        "production_storybook_delete",
        json!({ "projectId": project_id }),
    )
}

pub fn detail_of(result: Result<Value, Value>) -> String {
    result.unwrap_err()["detail"].as_str().unwrap().to_string()
}

pub fn draft_json(from: &str, to: &str) -> Value {
    json!({
        "from": from,
        "to": to,
        "shot": "wide",
        "prompt": format!("frame {from}-{to}"),
    })
}

pub fn entry_with_image(id: &str, name: &str, kind: LookbookKind, image: &Path) -> LookbookEntry {
    entry_of(
        id,
        name,
        kind,
        vec![variant_with_files("base", true, &[image], None)],
    )
}

pub fn get_storybook(host: &CommandHost, project_id: i64) -> Value {
    host.invoke(
        "production_storybook_get",
        json!({ "projectId": project_id }),
    )
    .unwrap()
}

pub fn image_files(folder: &Path, project_id: i64) -> Vec<PathBuf> {
    let mut pending = vec![storybook_dir(folder, project_id).join("images")];
    let mut files = Vec::new();
    while let Some(dir) = pending.pop() {
        let Ok(entries) = fs::read_dir(dir) else {
            continue;
        };
        for entry in entries {
            let path = entry.unwrap().path();
            if path.is_dir() {
                pending.push(path);
            } else {
                files.push(path);
            }
        }
    }
    files.sort();
    files
}

pub fn import_file_image(
    host: &CommandHost,
    chapter: &VoicedChapter,
    beat_no: u32,
    path: &Path,
) -> Result<Value, Value> {
    import_with(
        host,
        chapter,
        beat_no,
        json!({ "kind": "file", "path": path.to_string_lossy() }),
    )
}

pub fn import_library_image(
    host: &CommandHost,
    chapter: &VoicedChapter,
    beat_no: u32,
    image_id: i64,
) -> Result<Value, Value> {
    import_with(
        host,
        chapter,
        beat_no,
        json!({ "kind": "library", "imageId": image_id }),
    )
}

pub fn png_file(host: &CommandHost, name: &str) -> PathBuf {
    write_asset(host, name, &png_bytes(4, 3))
}

pub fn read_sheet_file(folder: &Path, project_id: i64, unit_id: &str) -> Option<Value> {
    fs::read(sheet_path(folder, project_id, unit_id))
        .ok()
        .map(|bytes| serde_json::from_slice(&bytes).unwrap())
}

pub fn save_beats(
    host: &CommandHost,
    chapter: &VoicedChapter,
    beats: Vec<Value>,
) -> Result<Value, Value> {
    save_beats_for(host, chapter.project_id, &chapter.unit_id, beats)
}

pub fn save_beats_for(
    host: &CommandHost,
    project_id: i64,
    chapter_id: &str,
    beats: Vec<Value>,
) -> Result<Value, Value> {
    host.invoke(
        "production_storybook_save",
        json!({
            "request": { "projectId": project_id, "chapterId": chapter_id, "beats": beats }
        }),
    )
}

pub fn save_halves(host: &CommandHost, chapter: &VoicedChapter) -> Value {
    save_beats(
        host,
        chapter,
        vec![
            draft_json(chapter.block(0), chapter.block(1)),
            draft_json(chapter.block(2), chapter.block(3)),
        ],
    )
    .unwrap()
}

pub fn sheet_path(folder: &Path, project_id: i64, unit_id: &str) -> PathBuf {
    storybook_dir(folder, project_id)
        .join("units")
        .join(format!("{unit_id}.json"))
}

pub fn silent_chapter(host: &CommandHost, count: usize) -> VoicedChapter {
    let (project_id, chapters) = project_with_chapters(host, &["One"]);
    let unit_id = chapters[0].clone();
    let block_ids: Vec<String> = (1..=count).map(|number| format!("b{number}")).collect();
    let blocks: Vec<Value> = block_ids
        .iter()
        .map(|id| block_json(id, "narration", &format!("Line   {id}"), ""))
        .collect();
    create_script(
        host,
        project_id,
        audiobook_script(vec![chapter_unit(&unit_id, json!(blocks))]),
    );
    VoicedChapter {
        project_id,
        unit_id,
        block_ids,
    }
}

pub fn storybook_dir(folder: &Path, project_id: i64) -> PathBuf {
    folder
        .join("projects")
        .join(project_id.to_string())
        .join("storybook")
}

pub fn timing_of(count: usize) -> ChapterTiming {
    ChapterTiming {
        blocks: (0..count)
            .map(|index| BlockTime {
                id: format!("b{}", index + 1),
                start_ms: block_start(index),
                end_ms: block_start(index) + BLOCK_MS,
            })
            .collect(),
        total_ms: chapter_total(count),
    }
}

pub fn touch_image(dir: &Path, name: &str) -> PathBuf {
    let path = dir.join(name);
    fs::write(&path, png_bytes(2, 2)).unwrap();
    path
}

pub fn variant_with_files(
    id: &str,
    base: bool,
    files: &[&Path],
    active: Option<i64>,
) -> LookbookVariant {
    LookbookVariant {
        id: id.to_string(),
        name: id.to_string(),
        base,
        active,
        versions: files
            .iter()
            .zip(1..)
            .map(|(path, no)| LookbookVersion {
                no,
                path: path.to_string_lossy().into_owned(),
                at: String::new(),
                source: LookbookSource::Generated,
            })
            .collect(),
        ..LookbookVariant::default()
    }
}

pub fn voiced_chapter(host: &CommandHost, count: usize) -> VoicedChapter {
    let chapter = silent_chapter(host, count);
    let voice = id_of(&create_voice(host, "Narrator"));
    let synthesizer = FakeSynthesizer::new();
    for id in &chapter.block_ids {
        let request = segment_request(&format!("Line {id}"), NARRATOR, voice);
        generate(
            host,
            &synthesizer,
            chapter.project_id,
            (&chapter.unit_id, id),
            &request,
        )
        .unwrap();
    }
    chapter
}

fn import_with(
    host: &CommandHost,
    chapter: &VoicedChapter,
    beat_no: u32,
    source: Value,
) -> Result<Value, Value> {
    host.invoke(
        "production_storybook_import",
        json!({
            "request": {
                "projectId": chapter.project_id,
                "chapterId": chapter.unit_id,
                "beatNo": beat_no,
                "source": source,
            }
        }),
    )
}
