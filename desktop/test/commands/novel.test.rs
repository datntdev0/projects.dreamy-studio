use crate::testing::files::digest_of;
use crate::testing::files::zip_bytes;
use crate::testing::host::CommandHost;
use serde_json::Value;
use serde_json::json;
use std::fs;
use std::path::Path;
use std::path::PathBuf;

struct Translation {
    content: &'static str,
    dir: &'static str,
    language: &'static str,
    title: &'static str,
}

type Entries = Vec<(String, Vec<u8>)>;

const CHAPTER_CONTENT: &str = "这是第一章的内容";
const CHAPTER_TITLE: &str = "这是第一章";
const CHAPTER_WORDS: i64 = 8;
const NOVEL_NAME: &str = "This is the name of novel";
const NOVEL_TITLE: &str = "这是小说的名字";
const SEARCH_BUDGET: usize = 500;

const ENGLISH: Translation = Translation {
    content: "this is chapter 1 content",
    dir: "en",
    language: "EN",
    title: "This is chapter 1",
};
const VIETNAMESE: Translation = Translation {
    content: "đây là nội dung chương 1",
    dir: "vi",
    language: "VI",
    title: "Đây là chương 1",
};
const TRANSLATIONS: [&Translation; 2] = [&ENGLISH, &VIETNAMESE];

fn chapter_entries(chapters: &[(&str, &str)]) -> Entries {
    let mut entries = vec![manifest_entry(chapters)];
    for (index, (_, content)) in chapters.iter().enumerate() {
        entries.push((chapter_file(index), content.as_bytes().to_vec()));
    }
    entries
}

fn chapter_file(index: usize) -> String {
    format!("chapters/{:03}.txt", index + 1)
}

fn chapter_id_at(chapters: &Value, index: usize) -> String {
    chapters[index]["id"].as_str().unwrap().to_string()
}

fn chapters_of(host: &CommandHost, novel_id: i64) -> Value {
    host.invoke("novel_chapters", json!({ "novelId": novel_id }))
        .unwrap()
}

fn code_of(result: Result<Value, Value>) -> String {
    result.unwrap_err()["code"].as_str().unwrap().to_string()
}

fn import_chapters(host: &CommandHost, chapters: &[(&str, &str)]) -> Value {
    let path = write_package(host, "novel", chapter_entries(chapters));
    import_from(host, &path).unwrap()
}

fn import_entries(host: &CommandHost, entries: Entries) -> Result<Value, Value> {
    let path = write_package(host, "novel", entries);
    import_from(host, &path)
}

fn import_from(host: &CommandHost, path: &Path) -> Result<Value, Value> {
    host.invoke(
        "novel_package_import",
        json!({ "path": path.to_string_lossy(), "meta": novel_input() }),
    )
}

fn import_mockup(host: &CommandHost) -> Value {
    import_chapters(host, &[(CHAPTER_TITLE, CHAPTER_CONTENT)])
}

fn import_translated_mockup(host: &CommandHost, chapters: &[(&str, &str)]) -> Value {
    let mut entries = chapter_entries(chapters);
    for translation in TRANSLATIONS {
        entries.push(translation_entry(translation, CHAPTER_CONTENT));
    }
    import_entries(host, entries).unwrap()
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

fn manifest_with(manifest: Value) -> (String, Vec<u8>) {
    (
        "manifest.json".to_string(),
        serde_json::to_vec(&manifest).unwrap(),
    )
}

fn novel_id_of(summary: &Value) -> i64 {
    summary["id"].as_i64().unwrap()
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

fn paragraphs_of(host: &CommandHost, novel_id: i64, chapter_id: &str) -> Value {
    host.invoke(
        "novel_chapter_read",
        json!({ "novelId": novel_id, "chapterId": chapter_id }),
    )
    .unwrap()
}

fn replace_manifest(mut entries: Entries, manifest: Value) -> Entries {
    entries[0] = manifest_with(manifest);
    entries
}

fn seqs_of(chapters: &Value) -> Vec<i64> {
    chapters
        .as_array()
        .unwrap()
        .iter()
        .map(|chapter| chapter["seq"].as_i64().unwrap())
        .collect()
}

fn steps_of(events: &[Value]) -> Vec<String> {
    events
        .iter()
        .map(|event| {
            format!(
                "{}:{}",
                event["step"].as_str().unwrap(),
                event["status"].as_str().unwrap()
            )
        })
        .collect()
}

fn titles_of(chapters: &Value) -> Vec<String> {
    chapters
        .as_array()
        .unwrap()
        .iter()
        .map(|chapter| chapter["title"].as_str().unwrap().to_string())
        .collect()
}

fn translation_entry(translation: &Translation, original: &str) -> (String, Vec<u8>) {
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

fn workspace_host() -> (CommandHost, PathBuf) {
    let host = CommandHost::new(Vec::new());
    let folder = host.enter_workspace();
    (host, folder)
}

fn write_package(host: &CommandHost, name: &str, entries: Entries) -> PathBuf {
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

mod novel_chapter_add {
    use super::*;

    #[test]
    fn appends_chapter_with_numbered_default_title() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_mockup(&host));

        let added = host
            .invoke(
                "novel_chapter_add",
                json!({ "novelId": novel_id, "title": "", "afterSeq": null }),
            )
            .unwrap();

        assert_eq!(added["title"], "Chapter 2");
        assert_eq!(added["seq"], 2);
        assert_eq!(added["wordCount"], 0);
    }

    #[test]
    fn inserts_after_position_keeping_sequence_contiguous() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_chapters(&host, &[("A", "a"), ("B", "b")]));

        host.invoke(
            "novel_chapter_add",
            json!({ "novelId": novel_id, "title": "X", "afterSeq": 1 }),
        )
        .unwrap();
        host.invoke(
            "novel_chapter_add",
            json!({ "novelId": novel_id, "title": "First", "afterSeq": 0 }),
        )
        .unwrap();

        let chapters = chapters_of(&host, novel_id);
        assert_eq!(titles_of(&chapters), ["First", "A", "X", "B"]);
        assert_eq!(seqs_of(&chapters), [1, 2, 3, 4]);
    }

    #[test]
    fn starts_the_new_chapter_without_paragraphs() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_mockup(&host));

        let added = host
            .invoke(
                "novel_chapter_add",
                json!({ "novelId": novel_id, "title": "Empty", "afterSeq": null }),
            )
            .unwrap();

        let chapter_id = added["id"].as_str().unwrap();
        assert_eq!(paragraphs_of(&host, novel_id, chapter_id), json!([]));
    }

    #[test]
    fn rejects_a_position_beyond_the_last_chapter() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_mockup(&host));

        let result = host.invoke(
            "novel_chapter_add",
            json!({ "novelId": novel_id, "title": "Late", "afterSeq": 5 }),
        );

        assert_eq!(code_of(result), "invalid_input");
        assert_eq!(chapters_of(&host, novel_id).as_array().unwrap().len(), 1);
    }
}

mod novel_chapter_delete {
    use super::*;

    #[test]
    fn removes_chapter_file_and_closes_sequence_gap() {
        let (host, folder) = workspace_host();
        let novel_id = novel_id_of(&import_chapters(
            &host,
            &[("A", "a"), ("B", "b"), ("C", "c")],
        ));
        let chapters = chapters_of(&host, novel_id);
        let doomed = chapter_id_at(&chapters, 1);

        let remaining = host
            .invoke(
                "novel_chapter_delete",
                json!({ "novelId": novel_id, "chapterId": doomed }),
            )
            .unwrap();

        assert_eq!(titles_of(&remaining), ["A", "C"]);
        assert_eq!(seqs_of(&remaining), [1, 2]);
        let file = folder
            .join("novels")
            .join(novel_id.to_string())
            .join(format!("chapter_{doomed}.json"));
        assert!(!file.exists());
    }

    #[test]
    fn rejects_a_chapter_that_does_not_exist() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_mockup(&host));

        let result = host.invoke(
            "novel_chapter_delete",
            json!({ "novelId": novel_id, "chapterId": "missing" }),
        );

        assert_eq!(code_of(result), "not_found");
    }
}

mod novel_chapter_move {
    use super::*;

    #[test]
    fn moves_a_chapter_and_renumbers_the_others() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_chapters(
            &host,
            &[("A", "a"), ("B", "b"), ("C", "c")],
        ));
        let last = chapter_id_at(&chapters_of(&host, novel_id), 2);

        let moved = host
            .invoke(
                "novel_chapter_move",
                json!({ "novelId": novel_id, "chapterId": last, "toSeq": 1 }),
            )
            .unwrap();

        assert_eq!(titles_of(&moved), ["C", "A", "B"]);
        assert_eq!(seqs_of(&moved), [1, 2, 3]);
        assert_eq!(chapters_of(&host, novel_id), moved);
    }

    #[test]
    fn rejects_a_position_outside_the_chapter_list() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_chapters(&host, &[("A", "a"), ("B", "b")]));
        let first = chapter_id_at(&chapters_of(&host, novel_id), 0);

        let beyond = host.invoke(
            "novel_chapter_move",
            json!({ "novelId": novel_id, "chapterId": first, "toSeq": 3 }),
        );
        let before = host.invoke(
            "novel_chapter_move",
            json!({ "novelId": novel_id, "chapterId": first, "toSeq": 0 }),
        );

        assert_eq!(code_of(beyond), "invalid_input");
        assert_eq!(code_of(before), "invalid_input");
        assert_eq!(titles_of(&chapters_of(&host, novel_id)), ["A", "B"]);
    }
}

mod novel_chapter_rename {
    use super::*;

    #[test]
    fn renames_the_chapter_and_lists_the_new_title() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_mockup(&host));
        let chapter_id = chapter_id_at(&chapters_of(&host, novel_id), 0);

        let renamed = host
            .invoke(
                "novel_chapter_rename",
                json!({ "novelId": novel_id, "chapterId": chapter_id, "title": "Renamed" }),
            )
            .unwrap();

        assert_eq!(renamed["title"], "Renamed");
        assert_eq!(titles_of(&chapters_of(&host, novel_id)), ["Renamed"]);
    }

    #[test]
    fn rejects_an_empty_or_overlong_title() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_mockup(&host));
        let chapter_id = chapter_id_at(&chapters_of(&host, novel_id), 0);
        let overlong = "x".repeat(201);

        let empty = host.invoke(
            "novel_chapter_rename",
            json!({ "novelId": novel_id, "chapterId": chapter_id, "title": "  " }),
        );
        let long = host.invoke(
            "novel_chapter_rename",
            json!({ "novelId": novel_id, "chapterId": chapter_id, "title": overlong }),
        );

        assert_eq!(code_of(empty), "invalid_input");
        assert_eq!(code_of(long), "invalid_input");
        assert_eq!(titles_of(&chapters_of(&host, novel_id)), [CHAPTER_TITLE]);
    }
}

mod novel_chapter_write {
    use super::*;

    #[test]
    fn replaces_the_chapter_text_and_recounts_the_words() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_mockup(&host));
        let chapter_id = chapter_id_at(&chapters_of(&host, novel_id), 0);

        let written = host
            .invoke(
                "novel_chapter_write",
                json!({
                    "novelId": novel_id,
                    "chapterId": chapter_id,
                    "text": "你好世界\n\n  hello world  \n",
                }),
            )
            .unwrap();

        assert_eq!(written["wordCount"], 6);
        assert_eq!(
            paragraphs_of(&host, novel_id, &chapter_id),
            json!([
                { "n": 1, "text": "你好世界", "hashcheck": digest_of("你好世界".as_bytes()) },
                { "n": 2, "text": "hello world", "hashcheck": digest_of(b"hello world") },
            ])
        );
        assert_eq!(chapters_of(&host, novel_id)[0]["wordCount"], 6);
    }

    #[test]
    fn clears_the_chapter_when_the_text_is_empty() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_mockup(&host));
        let chapter_id = chapter_id_at(&chapters_of(&host, novel_id), 0);

        let written = host
            .invoke(
                "novel_chapter_write",
                json!({ "novelId": novel_id, "chapterId": chapter_id, "text": "" }),
            )
            .unwrap();

        assert_eq!(written["wordCount"], 0);
        assert_eq!(paragraphs_of(&host, novel_id, &chapter_id), json!([]));
    }

    #[test]
    fn rejects_a_chapter_that_does_not_exist() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_mockup(&host));

        let result = host.invoke(
            "novel_chapter_write",
            json!({ "novelId": novel_id, "chapterId": "missing", "text": "lost" }),
        );

        assert_eq!(code_of(result), "not_found");
    }
}

mod novel_delete {
    use super::*;

    #[test]
    fn removes_the_novel_with_its_chapters_and_files() {
        let (host, folder) = workspace_host();
        let novel_id = novel_id_of(&import_mockup(&host));
        let novel_dir = folder.join("novels").join(novel_id.to_string());
        assert!(novel_dir.is_dir());

        let removed = host
            .invoke("novel_delete", json!({ "ids": [novel_id, 999] }))
            .unwrap();

        assert_eq!(removed, 1);
        assert_eq!(host.invoke("novel_list", json!({})).unwrap(), json!([]));
        assert!(!novel_dir.exists());
        let chapters = host.invoke("novel_chapters", json!({ "novelId": novel_id }));
        assert_eq!(code_of(chapters), "not_found");
    }

    #[test]
    fn keeps_the_other_novels_untouched() {
        let (host, folder) = workspace_host();
        let doomed = novel_id_of(&import_mockup(&host));
        let kept = novel_id_of(&import_chapters(&host, &[("Kept", "kept text")]));

        host.invoke("novel_delete", json!({ "ids": [doomed] }))
            .unwrap();

        let listed = host.invoke("novel_list", json!({})).unwrap();
        assert_eq!(listed.as_array().unwrap().len(), 1);
        assert_eq!(listed[0]["id"], kept);
        assert!(folder.join("novels").join(kept.to_string()).is_dir());
    }
}

mod novel_list {
    use super::*;

    #[test]
    fn reports_no_workspace_before_one_is_entered() {
        let host = CommandHost::new(Vec::new());
        host.manage_novel_services();

        let result = host.invoke("novel_list", json!({}));

        assert_eq!(code_of(result), "no_workspace");
    }

    #[test]
    fn lists_an_imported_novel_with_its_counts() {
        let (host, _) = workspace_host();
        let summary = import_mockup(&host);

        let listed = host.invoke("novel_list", json!({})).unwrap();

        assert_eq!(listed, json!([summary]));
    }
}

mod novel_package_import {
    use super::*;

    #[test]
    fn imports_the_mockup_package_as_chinese_novel() {
        let (host, _) = workspace_host();

        let summary = import_mockup(&host);

        assert_eq!(summary["title"], NOVEL_TITLE);
        assert_eq!(summary["name"], NOVEL_NAME);
        assert_eq!(summary["lang"], "ZH");
        assert_eq!(summary["origin"], "imported");
        assert_eq!(summary["chapterCount"], 1);
        assert_eq!(summary["wordCount"], CHAPTER_WORDS);
        assert_eq!(summary["translated"], json!({ "EN": 0, "VI": 0 }));
    }

    #[test]
    fn stores_the_chapter_so_the_reader_can_open_it() {
        let (host, folder) = workspace_host();
        let novel_id = novel_id_of(&import_mockup(&host));

        let chapters = chapters_of(&host, novel_id);

        assert_eq!(chapters.as_array().unwrap().len(), 1);
        assert_eq!(chapters[0]["title"], CHAPTER_TITLE);
        assert_eq!(chapters[0]["seq"], 1);
        assert_eq!(chapters[0]["wordCount"], CHAPTER_WORDS);
        let chapter_id = chapter_id_at(&chapters, 0);
        let hashcheck = digest_of(CHAPTER_CONTENT.as_bytes());
        assert_eq!(
            paragraphs_of(&host, novel_id, &chapter_id),
            json!([{ "n": 1, "text": CHAPTER_CONTENT, "hashcheck": hashcheck }])
        );
        let file = folder
            .join("novels")
            .join(novel_id.to_string())
            .join(format!("chapter_{chapter_id}.json"));
        let stored: Value = serde_json::from_slice(&fs::read(file).unwrap()).unwrap();
        assert_eq!(
            stored,
            json!({ "paragraphs": [{ "text": CHAPTER_CONTENT, "hashcheck": hashcheck }] })
        );
    }

    #[test]
    fn splits_lines_into_paragraphs_and_counts_cjk() {
        let (host, _) = workspace_host();

        let summary = import_chapters(
            &host,
            &[("Mixed", "\u{feff}你好世界\r\n\r\n  hello world  \n")],
        );

        let novel_id = novel_id_of(&summary);
        let chapter_id = chapter_id_at(&chapters_of(&host, novel_id), 0);
        let paragraphs = paragraphs_of(&host, novel_id, &chapter_id);
        assert_eq!(paragraphs[0]["text"], "你好世界");
        assert_eq!(paragraphs[1]["text"], "hello world");
        assert_eq!(paragraphs.as_array().unwrap().len(), 2);
        assert_eq!(summary["wordCount"], 6);
    }

    #[test]
    fn restores_the_translations_shipped_in_package() {
        let (host, _) = workspace_host();

        let summary = import_translated_mockup(&host, &[(CHAPTER_TITLE, CHAPTER_CONTENT)]);

        assert_eq!(summary["translated"], json!({ "EN": 1, "VI": 1 }));
    }

    #[test]
    fn rejects_a_package_without_a_manifest() {
        let (host, _) = workspace_host();
        let entries = vec![(chapter_file(0), CHAPTER_CONTENT.as_bytes().to_vec())];

        let result = import_entries(&host, entries);

        assert_eq!(code_of(result), "package_manifest");
    }

    #[test]
    fn rejects_an_unsupported_format_version() {
        let (host, _) = workspace_host();
        let entries = replace_manifest(
            chapter_entries(&[(CHAPTER_TITLE, CHAPTER_CONTENT)]),
            json!({
                "formatVersion": 2,
                "title": NOVEL_TITLE,
                "lang": "zh",
                "chapters": [{ "file": chapter_file(0), "title": CHAPTER_TITLE }],
            }),
        );

        let result = import_entries(&host, entries);

        assert_eq!(code_of(result), "package_manifest");
    }

    #[test]
    fn rejects_a_language_the_app_does_not_support() {
        let (host, _) = workspace_host();
        let entries = replace_manifest(
            chapter_entries(&[(CHAPTER_TITLE, CHAPTER_CONTENT)]),
            json!({
                "formatVersion": 1,
                "title": NOVEL_TITLE,
                "lang": "xx",
                "chapters": [{ "file": chapter_file(0), "title": CHAPTER_TITLE }],
            }),
        );

        let result = import_entries(&host, entries);

        assert_eq!(code_of(result), "package_manifest");
    }

    #[test]
    fn rejects_a_chapter_outside_the_chapters_folder() {
        let (host, _) = workspace_host();
        let mut entries = replace_manifest(
            chapter_entries(&[(CHAPTER_TITLE, CHAPTER_CONTENT)]),
            json!({
                "formatVersion": 1,
                "title": NOVEL_TITLE,
                "lang": "zh",
                "chapters": [{ "file": "elsewhere/001.txt", "title": CHAPTER_TITLE }],
            }),
        );
        entries.push((
            "elsewhere/001.txt".to_string(),
            CHAPTER_CONTENT.as_bytes().to_vec(),
        ));

        let result = import_entries(&host, entries);

        assert_eq!(code_of(result), "package_chapters");
    }

    #[test]
    fn rejects_a_chapter_path_outside_the_package() {
        let (host, _) = workspace_host();
        let entries = replace_manifest(
            chapter_entries(&[(CHAPTER_TITLE, CHAPTER_CONTENT)]),
            json!({
                "formatVersion": 1,
                "title": NOVEL_TITLE,
                "lang": "zh",
                "chapters": [{ "file": "chapters/../outside.txt", "title": CHAPTER_TITLE }],
            }),
        );

        let result = import_entries(&host, entries);

        assert_eq!(code_of(result), "package_chapters");
    }

    #[test]
    fn rejects_a_chapter_that_is_not_valid_utf8() {
        let (host, _) = workspace_host();
        let mut entries = chapter_entries(&[(CHAPTER_TITLE, CHAPTER_CONTENT)]);
        entries[1].1 = vec![0xC3, 0x28];

        let result = import_entries(&host, entries);

        assert_eq!(code_of(result), "package_chapters");
    }

    #[test]
    fn rejects_a_file_that_is_not_a_zip_archive() {
        let (host, _) = workspace_host();
        let path = host.root().join("broken.dsnovel");
        fs::write(&path, b"not a zip archive").unwrap();

        let result = import_from(&host, &path);

        assert_eq!(code_of(result), "package_open");
    }

    #[test]
    fn leaves_no_novel_when_attachment_is_invalid() {
        let (host, folder) = workspace_host();
        let mut entries = chapter_entries(&[(CHAPTER_TITLE, CHAPTER_CONTENT)]);
        entries.push((
            "translation/guidelines.json".to_string(),
            b"{ not json".to_vec(),
        ));

        let result = import_entries(&host, entries);

        assert_eq!(code_of(result), "package_format");
        assert_eq!(host.invoke("novel_list", json!({})).unwrap(), json!([]));
        let novels = folder.join("novels");
        let leftovers = fs::read_dir(&novels).map_or(0, |entries| entries.count());
        assert_eq!(leftovers, 0);
    }
}

mod novel_package_inspect {
    use super::*;

    #[test]
    fn streams_checks_and_summarizes_mockup_package() {
        let (host, _) = workspace_host();
        let path = write_package(
            &host,
            "novel",
            chapter_entries(&[(CHAPTER_TITLE, CHAPTER_CONTENT)]),
        );

        let run = host.inspect_package(&path);

        assert_eq!(
            steps_of(&run.events),
            [
                "format:running",
                "format:ok",
                "open:running",
                "open:ok",
                "manifest:running",
                "manifest:ok",
                "chapters:running",
                "chapters:ok",
                "list:running",
                "list:ok",
                "cover:running",
                "cover:warn",
            ]
        );
        let summary = run.result.unwrap();
        assert_eq!(summary["title"], NOVEL_TITLE);
        assert_eq!(summary["name"], NOVEL_NAME);
        assert_eq!(summary["lang"], "ZH");
        assert_eq!(summary["chapterCount"], 1);
        assert_eq!(summary["wordCount"], CHAPTER_WORDS);
        assert_eq!(summary["hasCover"], false);
        assert_eq!(summary["cover"], Value::Null);
    }

    #[test]
    fn does_not_touch_the_workspace_while_inspecting() {
        let (host, _) = workspace_host();
        let path = write_package(
            &host,
            "novel",
            chapter_entries(&[(CHAPTER_TITLE, CHAPTER_CONTENT)]),
        );

        host.inspect_package(&path).result.unwrap();

        assert_eq!(host.invoke("novel_list", json!({})).unwrap(), json!([]));
    }

    #[test]
    fn fails_manifest_check_without_manifest() {
        let (host, _) = workspace_host();
        let entries = vec![(chapter_file(0), CHAPTER_CONTENT.as_bytes().to_vec())];
        let path = write_package(&host, "novel", entries);

        let run = host.inspect_package(&path);

        let steps = steps_of(&run.events);
        assert_eq!(steps.last().unwrap(), "manifest:fail");
        assert_eq!(code_of(run.result), "package_manifest");
    }

    #[test]
    fn fails_format_check_for_non_package_file() {
        let (host, _) = workspace_host();
        let path = host.root().join("novel.txt");
        fs::write(&path, CHAPTER_CONTENT).unwrap();

        let run = host.inspect_package(&path);

        assert_eq!(steps_of(&run.events), ["format:running", "format:fail"]);
        assert_eq!(code_of(run.result), "package_format");
    }
}

mod novel_paragraph_add {
    use super::*;

    #[test]
    fn appends_the_paragraph_after_the_existing_ones() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_mockup(&host));
        let chapter_id = chapter_id_at(&chapters_of(&host, novel_id), 0);

        let updated = host
            .invoke(
                "novel_paragraph_add",
                json!({ "novelId": novel_id, "chapterId": chapter_id, "text": "这是第二段" }),
            )
            .unwrap();

        assert_eq!(updated["wordCount"], CHAPTER_WORDS + 5);
        let paragraphs = paragraphs_of(&host, novel_id, &chapter_id);
        assert_eq!(paragraphs[0]["text"], CHAPTER_CONTENT);
        assert_eq!(paragraphs[1]["n"], 2);
        assert_eq!(paragraphs[1]["text"], "这是第二段");
    }
}

mod novel_paragraph_update {
    use super::*;

    #[test]
    fn replaces_only_the_requested_paragraph() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_chapters(&host, &[("A", "first\nsecond")]));
        let chapter_id = chapter_id_at(&chapters_of(&host, novel_id), 0);

        host.invoke(
            "novel_paragraph_update",
            json!({ "novelId": novel_id, "chapterId": chapter_id, "n": 2, "text": "changed" }),
        )
        .unwrap();

        assert_eq!(
            paragraphs_of(&host, novel_id, &chapter_id),
            json!([
                { "n": 1, "text": "first", "hashcheck": digest_of(b"first") },
                { "n": 2, "text": "changed", "hashcheck": digest_of(b"changed") },
            ])
        );
    }

    #[test]
    fn rejects_a_paragraph_number_outside_the_chapter() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_mockup(&host));
        let chapter_id = chapter_id_at(&chapters_of(&host, novel_id), 0);

        let beyond = host.invoke(
            "novel_paragraph_update",
            json!({ "novelId": novel_id, "chapterId": chapter_id, "n": 2, "text": "late" }),
        );
        let zero = host.invoke(
            "novel_paragraph_update",
            json!({ "novelId": novel_id, "chapterId": chapter_id, "n": 0, "text": "early" }),
        );

        assert_eq!(code_of(beyond), "paragraph_out_of_range");
        assert_eq!(code_of(zero), "paragraph_out_of_range");
        assert_eq!(
            paragraphs_of(&host, novel_id, &chapter_id)[0]["text"],
            CHAPTER_CONTENT
        );
    }

    #[test]
    fn rejects_an_empty_replacement() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_mockup(&host));
        let chapter_id = chapter_id_at(&chapters_of(&host, novel_id), 0);

        let result = host.invoke(
            "novel_paragraph_update",
            json!({ "novelId": novel_id, "chapterId": chapter_id, "n": 1, "text": "  " }),
        );

        assert_eq!(code_of(result), "invalid_input");
        assert_eq!(
            paragraphs_of(&host, novel_id, &chapter_id)[0]["text"],
            CHAPTER_CONTENT
        );
    }
}

mod novel_search {
    use super::*;

    fn search(host: &CommandHost, novel_id: i64, query: &str) -> Value {
        host.invoke(
            "novel_search",
            json!({ "novelId": novel_id, "query": query }),
        )
        .unwrap()
    }

    #[test]
    fn finds_chinese_paragraphs_ignoring_spaces() {
        let (host, _) = workspace_host();
        let summary = import_mockup(&host);
        let novel_id = novel_id_of(&summary);
        let chapter_id = chapter_id_at(&chapters_of(&host, novel_id), 0);

        let found = search(&host, novel_id, "  第一章的内容 ");

        assert_eq!(
            found,
            json!([{
                "chapterId": chapter_id,
                "seq": 1,
                "title": CHAPTER_TITLE,
                "titleMatch": false,
                "hits": [{ "n": 1, "text": CHAPTER_CONTENT }],
            }])
        );
    }

    #[test]
    fn matches_title_and_paragraph_of_same_word() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_mockup(&host));

        let found = search(&host, novel_id, "第一章");

        assert_eq!(found[0]["titleMatch"], true);
        assert_eq!(found[0]["hits"][0]["text"], CHAPTER_CONTENT);
    }

    #[test]
    fn ignores_letter_case_in_latin_text() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_chapters(&host, &[(CHAPTER_TITLE, "Hello 世界")]));

        let found = search(&host, novel_id, "HELLO");

        assert_eq!(found[0]["hits"], json!([{ "n": 1, "text": "Hello 世界" }]));
    }

    #[test]
    fn reports_a_title_match_without_any_paragraph_hit() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_chapters(
            &host,
            &[("龙门", "普通文本"), ("其他", "更多文本")],
        ));

        let found = search(&host, novel_id, "龙门");

        let matches = found.as_array().unwrap();
        assert_eq!(matches.len(), 1);
        assert_eq!(matches[0]["seq"], 1);
        assert_eq!(matches[0]["titleMatch"], true);
        assert_eq!(matches[0]["hits"], json!([]));
    }

    #[test]
    fn omits_unmatched_chapters_and_ignores_blank_query() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_chapters(
            &host,
            &[("甲", "这里什么也没有"), ("乙", "里面有一根针")],
        ));

        let found = search(&host, novel_id, "一根针");
        let blank = search(&host, novel_id, "   ");
        let absent = search(&host, novel_id, "干草堆");

        assert_eq!(found.as_array().unwrap().len(), 1);
        assert_eq!(found[0]["seq"], 2);
        assert_eq!(blank, json!([]));
        assert_eq!(absent, json!([]));
    }

    #[test]
    fn stops_at_the_hit_budget_shared_by_all_chapters() {
        let (host, _) = workspace_host();
        let crowded = vec!["匹配的句子"; SEARCH_BUDGET + 100].join("\n");
        let novel_id = novel_id_of(&import_chapters(
            &host,
            &[("拥挤", crowded.as_str()), ("之后", "匹配的句子")],
        ));

        let found = search(&host, novel_id, "匹配");

        let matches = found.as_array().unwrap();
        assert_eq!(matches.len(), 1);
        assert_eq!(matches[0]["hits"].as_array().unwrap().len(), SEARCH_BUDGET);
    }

    #[test]
    fn finds_text_the_user_just_edited() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_mockup(&host));
        let chapter_id = chapter_id_at(&chapters_of(&host, novel_id), 0);
        host.invoke(
            "novel_chapter_write",
            json!({ "novelId": novel_id, "chapterId": chapter_id, "text": "fresh words" }),
        )
        .unwrap();

        let old = search(&host, novel_id, "内容");
        let fresh = search(&host, novel_id, "fresh");

        assert_eq!(old, json!([]));
        assert_eq!(fresh[0]["hits"][0]["text"], "fresh words");
    }
}

mod novel_translation_get {
    use super::*;

    fn translate(host: &CommandHost, novel_id: i64, language: &str) -> Result<Value, Value> {
        host.invoke(
            "novel_translation_get",
            json!({ "novelId": novel_id, "target": language }),
        )
    }

    fn translated_passage(translation: &Translation) -> Value {
        json!({
            "title": translation.title,
            "paragraphs": [{
                "n": 1,
                "originalHashcheck": digest_of(CHAPTER_CONTENT.as_bytes()),
                "text": translation.content,
                "note": "",
            }],
        })
    }

    #[test]
    fn returns_only_chapters_translated_for_each_target() {
        let (host, _) = workspace_host();
        let summary = import_translated_mockup(
            &host,
            &[
                (CHAPTER_TITLE, CHAPTER_CONTENT),
                ("这是第二章", "这是第二章的内容"),
            ],
        );
        let novel_id = novel_id_of(&summary);
        let translated_id = chapter_id_at(&chapters_of(&host, novel_id), 0);

        for translation in TRANSLATIONS {
            let result = translate(&host, novel_id, translation.language).unwrap();

            let mut expected = json!({});
            expected[translated_id.as_str()] = translated_passage(translation);
            assert_eq!(result["chapters"], expected);
            assert_eq!(result["warnings"], json!([]));
        }
    }

    #[test]
    fn accepts_the_target_language_in_lower_case() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_translated_mockup(
            &host,
            &[(CHAPTER_TITLE, CHAPTER_CONTENT)],
        ));

        for translation in TRANSLATIONS {
            let result = translate(&host, novel_id, translation.dir).unwrap();

            let chapter = result["chapters"].as_object().unwrap().values().next();
            assert_eq!(chapter.unwrap()["title"], translation.title);
        }
    }

    #[test]
    fn keeps_chinese_original_beside_translations() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_translated_mockup(
            &host,
            &[(CHAPTER_TITLE, CHAPTER_CONTENT)],
        ));
        let chapter_id = chapter_id_at(&chapters_of(&host, novel_id), 0);

        let original = paragraphs_of(&host, novel_id, &chapter_id);

        assert_eq!(original[0]["text"], CHAPTER_CONTENT);
        for translation in TRANSLATIONS {
            assert!(translate(&host, novel_id, translation.language).is_ok());
        }
    }

    #[test]
    fn warns_each_target_when_original_changed_later() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_translated_mockup(
            &host,
            &[(CHAPTER_TITLE, CHAPTER_CONTENT)],
        ));
        let chapter_id = chapter_id_at(&chapters_of(&host, novel_id), 0);
        host.invoke(
            "novel_paragraph_update",
            json!({ "novelId": novel_id, "chapterId": chapter_id, "n": 1, "text": "这是修改后的内容" }),
        )
        .unwrap();

        for translation in TRANSLATIONS {
            let result = translate(&host, novel_id, translation.language).unwrap();

            assert_eq!(
                result["warnings"],
                json!([{ "kind": "source", "chapterId": chapter_id, "n": 1, "entryId": null }])
            );
            let kept = &result["chapters"][chapter_id.as_str()]["paragraphs"][0]["text"];
            assert_eq!(kept, translation.content);
        }
    }

    #[test]
    fn returns_no_chapters_for_untranslated_novel() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_mockup(&host));

        for translation in TRANSLATIONS {
            let result = translate(&host, novel_id, translation.language).unwrap();

            assert_eq!(result["chapters"], json!({}));
        }
    }

    #[test]
    fn rejects_the_original_language_as_target() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_mockup(&host));

        let result = translate(&host, novel_id, "ZH");

        assert_eq!(code_of(result), "invalid_input");
    }
}
