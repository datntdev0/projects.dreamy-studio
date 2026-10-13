use crate::testing::host::CommandHost;
use crate::testing::novels::CHAPTER_CONTENT;
use crate::testing::novels::CHAPTER_TITLE;
use crate::testing::novels::ENGLISH;
use crate::testing::novels::VIETNAMESE;
use crate::testing::novels::chapter_id_at;
use crate::testing::novels::chapters_of;
use crate::testing::novels::code_of;
use crate::testing::novels::import_chapters;
use crate::testing::novels::import_mockup;
use crate::testing::novels::import_translated_mockup;
use crate::testing::novels::novel_id_of;
use crate::testing::novels::paragraphs_of;
use crate::testing::novels::workspace_host;
use serde_json::Value;
use serde_json::json;

const FIRST_CHAPTER_WORD: &str = "第一章";
const MISSING_ID: i64 = 999;
const UNHONOURED_DST: &str = "xyz";

fn add_entry(host: &CommandHost, novel_id: i64, target: &str, src: &str, dst: &str) -> Value {
    try_add_entry(host, novel_id, target, src, dst, "term").unwrap()
}

fn dismiss_entry(
    host: &CommandHost,
    novel_id: i64,
    chapter_id: &str,
    entry_id: i64,
) -> Result<Value, Value> {
    host.invoke(
        "novel_translation_entry_dismiss",
        json!({
            "novelId": novel_id,
            "target": "VI",
            "chapterId": chapter_id,
            "n": 1,
            "entryId": entry_id,
        }),
    )
}

fn dismiss_passage(host: &CommandHost, novel_id: i64, chapter_id: &str) -> Result<Value, Value> {
    host.invoke(
        "novel_translation_passage_dismiss",
        json!({ "novelId": novel_id, "target": "VI", "chapterId": chapter_id, "n": 1 }),
    )
}

fn edit_original(host: &CommandHost, novel_id: i64, chapter_id: &str, text: &str) {
    host.invoke(
        "novel_paragraph_update",
        json!({ "novelId": novel_id, "chapterId": chapter_id, "n": 1, "text": text }),
    )
    .unwrap();
}

fn guidelines_of(translation: &Value) -> &str {
    translation["guidelines"].as_str().unwrap()
}

fn kinds_of(translation: &Value) -> Vec<String> {
    translation["warnings"]
        .as_array()
        .unwrap()
        .iter()
        .map(|warning| warning["kind"].as_str().unwrap().to_string())
        .collect()
}

fn original_hash(host: &CommandHost, novel_id: i64, chapter_id: &str) -> String {
    let paragraphs = paragraphs_of(host, novel_id, chapter_id);
    paragraphs[0]["hashcheck"].as_str().unwrap().to_string()
}

fn save_guidelines(host: &CommandHost, novel_id: i64, target: &str, text: &str) -> Value {
    host.invoke(
        "novel_translation_guidelines_save",
        json!({ "novelId": novel_id, "target": target, "text": text }),
    )
    .unwrap()
}

fn save_note(
    host: &CommandHost,
    novel_id: i64,
    chapter_id: &str,
    text: &str,
) -> Result<Value, Value> {
    host.invoke(
        "novel_translation_note_save",
        json!({
            "novelId": novel_id,
            "target": "VI",
            "chapterId": chapter_id,
            "n": 1,
            "text": text,
        }),
    )
}

fn save_passage(
    host: &CommandHost,
    novel_id: i64,
    chapter_id: &str,
    text: &str,
) -> Result<Value, Value> {
    host.invoke(
        "novel_translation_passage_save",
        json!({
            "novelId": novel_id,
            "target": "VI",
            "chapterId": chapter_id,
            "n": 1,
            "text": text,
        }),
    )
}

fn translated_novel() -> (CommandHost, i64, String) {
    let (host, _) = workspace_host();
    let summary = import_translated_mockup(&host, &[(CHAPTER_TITLE, CHAPTER_CONTENT)]);
    let novel_id = novel_id_of(&summary);
    let chapter_id = chapter_id_at(&chapters_of(&host, novel_id), 0);
    (host, novel_id, chapter_id)
}

fn translation_of(host: &CommandHost, novel_id: i64, target: &str) -> Value {
    host.invoke(
        "novel_translation_get",
        json!({ "novelId": novel_id, "target": target }),
    )
    .unwrap()
}

fn try_add_entry(
    host: &CommandHost,
    novel_id: i64,
    target: &str,
    src: &str,
    dst: &str,
    kind: &str,
) -> Result<Value, Value> {
    host.invoke(
        "novel_translation_dict_add",
        json!({
            "novelId": novel_id,
            "target": target,
            "input": { "src": src, "dst": dst, "type": kind },
        }),
    )
}

fn warning_of(kind: &str, chapter_id: &str, entry_id: Option<i64>) -> Value {
    json!({ "kind": kind, "chapterId": chapter_id, "n": 1, "entryId": entry_id })
}

mod novel_translation_dict_add {
    use super::*;

    #[test]
    fn returns_the_entry_and_flagged_count() {
        let (host, novel_id, _) = translated_novel();

        let change = add_entry(&host, novel_id, "VI", FIRST_CHAPTER_WORD, UNHONOURED_DST);

        assert_eq!(
            change,
            json!({
                "entry": {
                    "id": 1,
                    "src": FIRST_CHAPTER_WORD,
                    "dst": UNHONOURED_DST,
                    "type": "term",
                    "note": "",
                },
                "flagged": 1,
            })
        );
    }

    #[test]
    fn appears_in_the_translation_with_its_warning() {
        let (host, novel_id, chapter_id) = translated_novel();
        let change = add_entry(&host, novel_id, "VI", FIRST_CHAPTER_WORD, UNHONOURED_DST);

        let translation = translation_of(&host, novel_id, "VI");

        assert_eq!(translation["dict"], json!([change["entry"]]));
        assert_eq!(
            translation["warnings"],
            json!([warning_of("dict", &chapter_id, Some(1))])
        );
    }

    #[test]
    fn flags_nothing_when_translation_has_destination() {
        let (host, novel_id, _) = translated_novel();

        let change = add_entry(&host, novel_id, "VI", FIRST_CHAPTER_WORD, "chương 1");

        assert_eq!(change["flagged"], 0);
        assert_eq!(translation_of(&host, novel_id, "VI")["warnings"], json!([]));
    }

    #[test]
    fn counts_only_translated_paragraphs_violating() {
        let (host, _) = workspace_host();
        let summary = import_chapters(
            &host,
            &[("A", "苹果好吃\n苹果很甜\n苹果派\n香蕉"), ("B", "苹果汁")],
        );
        let novel_id = novel_id_of(&summary);
        let chapter_id = chapter_id_at(&chapters_of(&host, novel_id), 0);
        host.invoke(
            "novel_translation_chapter_write",
            json!({
                "novelId": novel_id,
                "target": "VI",
                "chapterId": chapter_id,
                "input": { "paragraphs": ["táo ngon", "quả ngọt", "bánh", "chuối"] },
            }),
        )
        .unwrap();

        let change = add_entry(&host, novel_id, "VI", "苹果", "táo");

        assert_eq!(change["flagged"], 2);
        let kinds = kinds_of(&translation_of(&host, novel_id, "VI"));
        assert_eq!(kinds, ["dict", "dict"]);
    }

    #[test]
    fn trims_every_text_field() {
        let (host, novel_id, _) = translated_novel();

        let change = host
            .invoke(
                "novel_translation_dict_add",
                json!({
                    "novelId": novel_id,
                    "target": "VI",
                    "input": { "src": " 第一章 ", "dst": " chương 1 ", "type": "term", "note": " n " },
                }),
            )
            .unwrap();

        assert_eq!(change["entry"]["src"], FIRST_CHAPTER_WORD);
        assert_eq!(change["entry"]["dst"], "chương 1");
        assert_eq!(change["entry"]["note"], "n");
    }

    #[test]
    fn rejects_a_duplicate_source_in_the_same_target() {
        let (host, novel_id, _) = translated_novel();
        add_entry(&host, novel_id, "VI", FIRST_CHAPTER_WORD, "chương 1");

        let result = try_add_entry(&host, novel_id, "VI", FIRST_CHAPTER_WORD, "khác", "name");

        assert_eq!(code_of(result), "dictionary_duplicate");
        let dict = translation_of(&host, novel_id, "VI")["dict"].clone();
        assert_eq!(dict.as_array().unwrap().len(), 1);
    }

    #[test]
    fn allows_the_same_source_in_the_other_target() {
        let (host, novel_id, _) = translated_novel();
        add_entry(&host, novel_id, "VI", FIRST_CHAPTER_WORD, "chương 1");

        let change = add_entry(&host, novel_id, "EN", FIRST_CHAPTER_WORD, "chapter 1");

        assert_eq!(change["entry"]["id"], 2);
        assert_eq!(translation_of(&host, novel_id, "VI")["dict"][0]["id"], 1);
        assert_eq!(translation_of(&host, novel_id, "EN")["dict"][0]["id"], 2);
    }

    #[test]
    fn rejects_an_unknown_entry_type() {
        let (host, novel_id, _) = translated_novel();

        let result = try_add_entry(&host, novel_id, "VI", "src", "dst", "weapon");

        assert_eq!(code_of(result), "invalid_input");
    }

    #[test]
    fn rejects_blank_source_and_destination() {
        let (host, novel_id, _) = translated_novel();

        let blank_src = try_add_entry(&host, novel_id, "VI", "  ", "dst", "term");
        let blank_dst = try_add_entry(&host, novel_id, "VI", "src", "  ", "term");

        assert_eq!(code_of(blank_src), "invalid_input");
        assert_eq!(code_of(blank_dst), "invalid_input");
    }

    #[test]
    fn rejects_an_unsupported_target() {
        let (host, novel_id, _) = translated_novel();

        let result = try_add_entry(&host, novel_id, "FR", "src", "dst", "term");

        assert_eq!(code_of(result), "invalid_input");
    }

    #[test]
    fn rejects_an_unknown_novel() {
        let (host, _) = workspace_host();

        let result = try_add_entry(&host, MISSING_ID, "VI", "src", "dst", "term");

        assert_eq!(code_of(result), "not_found");
    }
}

mod novel_translation_dict_delete {
    use super::*;

    fn delete_entry(host: &CommandHost, novel_id: i64, id: i64) -> Result<Value, Value> {
        host.invoke(
            "novel_translation_dict_delete",
            json!({ "novelId": novel_id, "id": id }),
        )
    }

    #[test]
    fn removes_the_entry_and_its_warning() {
        let (host, novel_id, _) = translated_novel();
        let change = add_entry(&host, novel_id, "VI", FIRST_CHAPTER_WORD, UNHONOURED_DST);
        let id = change["entry"]["id"].as_i64().unwrap();

        let result = delete_entry(&host, novel_id, id);

        assert_eq!(result, Ok(Value::Null));
        let translation = translation_of(&host, novel_id, "VI");
        assert_eq!(translation["dict"], json!([]));
        assert_eq!(translation["warnings"], json!([]));
    }

    #[test]
    fn finds_the_entry_in_the_other_target() {
        let (host, novel_id, _) = translated_novel();
        add_entry(&host, novel_id, "VI", "a", "b");
        let english = add_entry(&host, novel_id, "EN", "a", "b");
        let id = english["entry"]["id"].as_i64().unwrap();

        delete_entry(&host, novel_id, id).unwrap();

        assert_eq!(translation_of(&host, novel_id, "EN")["dict"], json!([]));
        let vietnamese = translation_of(&host, novel_id, "VI")["dict"].clone();
        assert_eq!(vietnamese.as_array().unwrap().len(), 1);
    }

    #[test]
    fn rejects_an_unknown_entry() {
        let (host, novel_id, _) = translated_novel();

        let result = delete_entry(&host, novel_id, MISSING_ID);

        assert_eq!(code_of(result), "not_found");
    }
}

mod novel_translation_dict_update {
    use super::*;

    fn update_entry(
        host: &CommandHost,
        novel_id: i64,
        id: i64,
        patch: Value,
    ) -> Result<Value, Value> {
        host.invoke(
            "novel_translation_dict_update",
            json!({ "novelId": novel_id, "id": id, "patch": patch }),
        )
    }

    #[test]
    fn changes_only_the_patched_fields() {
        let (host, novel_id, _) = translated_novel();
        add_entry(&host, novel_id, "VI", FIRST_CHAPTER_WORD, "chương 1");

        let change = update_entry(&host, novel_id, 1, json!({ "note": " hint " })).unwrap();

        assert_eq!(
            change["entry"],
            json!({
                "id": 1,
                "src": FIRST_CHAPTER_WORD,
                "dst": "chương 1",
                "type": "term",
                "note": "hint",
            })
        );
        assert_eq!(
            translation_of(&host, novel_id, "VI")["dict"],
            json!([change["entry"]])
        );
    }

    #[test]
    fn recounts_flagged_paragraphs() {
        let (host, novel_id, _) = translated_novel();
        add_entry(&host, novel_id, "VI", FIRST_CHAPTER_WORD, UNHONOURED_DST);

        let fixed = update_entry(&host, novel_id, 1, json!({ "dst": "chương 1" })).unwrap();
        let broken = update_entry(&host, novel_id, 1, json!({ "dst": UNHONOURED_DST })).unwrap();

        assert_eq!(fixed["flagged"], 0);
        assert_eq!(broken["flagged"], 1);
    }

    #[test]
    fn finds_the_target_from_the_entry_id() {
        let (host, novel_id, _) = translated_novel();
        add_entry(&host, novel_id, "VI", "a", "b");
        let english = add_entry(&host, novel_id, "EN", "a", "b");
        let id = english["entry"]["id"].as_i64().unwrap();

        update_entry(&host, novel_id, id, json!({ "dst": "changed" })).unwrap();

        assert_eq!(
            translation_of(&host, novel_id, "EN")["dict"][0]["dst"],
            "changed"
        );
        assert_eq!(translation_of(&host, novel_id, "VI")["dict"][0]["dst"], "b");
    }

    #[test]
    fn rejects_a_source_used_by_another_entry() {
        let (host, novel_id, _) = translated_novel();
        add_entry(&host, novel_id, "VI", "first", "1");
        add_entry(&host, novel_id, "VI", "second", "2");

        let result = update_entry(&host, novel_id, 2, json!({ "src": "first" }));

        assert_eq!(code_of(result), "dictionary_duplicate");
    }

    #[test]
    fn keeps_the_entry_source_when_resaved() {
        let (host, novel_id, _) = translated_novel();
        add_entry(&host, novel_id, "VI", "first", "1");

        let result = update_entry(&host, novel_id, 1, json!({ "src": "first", "dst": "2" }));

        assert_eq!(result.unwrap()["entry"]["dst"], "2");
    }

    #[test]
    fn rejects_an_unknown_type_and_blank_text() {
        let (host, novel_id, _) = translated_novel();
        add_entry(&host, novel_id, "VI", "first", "1");

        let bad_type = update_entry(&host, novel_id, 1, json!({ "type": "weapon" }));
        let blank_dst = update_entry(&host, novel_id, 1, json!({ "dst": " " }));

        assert_eq!(code_of(bad_type), "invalid_input");
        assert_eq!(code_of(blank_dst), "invalid_input");
    }

    #[test]
    fn rejects_an_unknown_entry() {
        let (host, novel_id, _) = translated_novel();

        let result = update_entry(&host, novel_id, MISSING_ID, json!({ "dst": "x" }));

        assert_eq!(code_of(result), "not_found");
    }
}

mod novel_translation_entry_dismiss {
    use super::*;

    #[test]
    fn removes_the_dict_warning_keeping_the_text() {
        let (host, novel_id, chapter_id) = translated_novel();
        add_entry(&host, novel_id, "VI", FIRST_CHAPTER_WORD, UNHONOURED_DST);

        let chapter = dismiss_entry(&host, novel_id, &chapter_id, 1).unwrap();

        assert_eq!(chapter["paragraphs"][0]["text"], VIETNAMESE.content);
        assert_eq!(translation_of(&host, novel_id, "VI")["warnings"], json!([]));
    }

    #[test]
    fn returns_after_the_passage_text_changes() {
        let (host, novel_id, chapter_id) = translated_novel();
        add_entry(&host, novel_id, "VI", FIRST_CHAPTER_WORD, UNHONOURED_DST);
        dismiss_entry(&host, novel_id, &chapter_id, 1).unwrap();

        save_passage(&host, novel_id, &chapter_id, "một nội dung khác").unwrap();

        assert_eq!(
            translation_of(&host, novel_id, "VI")["warnings"],
            json!([warning_of("dict", &chapter_id, Some(1))])
        );
    }

    #[test]
    fn stays_dismissed_when_the_passage_is_unchanged() {
        let (host, novel_id, chapter_id) = translated_novel();
        add_entry(&host, novel_id, "VI", FIRST_CHAPTER_WORD, UNHONOURED_DST);
        dismiss_entry(&host, novel_id, &chapter_id, 1).unwrap();

        save_passage(&host, novel_id, &chapter_id, VIETNAMESE.content).unwrap();

        assert_eq!(translation_of(&host, novel_id, "VI")["warnings"], json!([]));
    }

    #[test]
    fn returns_after_the_dictionary_destination_changes() {
        let (host, novel_id, chapter_id) = translated_novel();
        add_entry(&host, novel_id, "VI", FIRST_CHAPTER_WORD, UNHONOURED_DST);
        dismiss_entry(&host, novel_id, &chapter_id, 1).unwrap();

        host.invoke(
            "novel_translation_dict_update",
            json!({ "novelId": novel_id, "id": 1, "patch": { "dst": "abc" } }),
        )
        .unwrap();

        assert_eq!(kinds_of(&translation_of(&host, novel_id, "VI")), ["dict"]);
    }

    #[test]
    fn rejects_an_unknown_entry() {
        let (host, novel_id, chapter_id) = translated_novel();

        let result = dismiss_entry(&host, novel_id, &chapter_id, MISSING_ID);

        assert_eq!(code_of(result), "not_found");
    }

    #[test]
    fn rejects_a_chapter_without_translation() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_mockup(&host));
        let chapter_id = chapter_id_at(&chapters_of(&host, novel_id), 0);
        add_entry(&host, novel_id, "VI", FIRST_CHAPTER_WORD, UNHONOURED_DST);

        let result = dismiss_entry(&host, novel_id, &chapter_id, 1);

        assert_eq!(code_of(result), "not_found");
    }
}

mod novel_translation_guidelines_save {
    use super::*;

    #[test]
    fn trims_the_text_and_reports_the_change() {
        let (host, novel_id, _) = translated_novel();

        let changed = save_guidelines(&host, novel_id, "VI", "  keep names  \n");

        assert_eq!(changed, json!(true));
        let translation = translation_of(&host, novel_id, "VI");
        assert_eq!(guidelines_of(&translation), "keep names");
    }

    #[test]
    fn reports_no_change_for_the_same_text() {
        let (host, novel_id, _) = translated_novel();
        save_guidelines(&host, novel_id, "VI", "keep names");

        let same = save_guidelines(&host, novel_id, "VI", "keep names");
        let padded = save_guidelines(&host, novel_id, "VI", "  keep names ");

        assert_eq!(same, json!(false));
        assert_eq!(padded, json!(false));
    }

    #[test]
    fn reports_no_change_for_empty_text_at_first() {
        let (host, novel_id, _) = translated_novel();

        let changed = save_guidelines(&host, novel_id, "VI", "   ");

        assert_eq!(changed, json!(false));
    }

    #[test]
    fn clears_the_guidelines_with_empty_text() {
        let (host, novel_id, _) = translated_novel();
        save_guidelines(&host, novel_id, "VI", "keep names");

        let changed = save_guidelines(&host, novel_id, "VI", "");

        assert_eq!(changed, json!(true));
        let translation = translation_of(&host, novel_id, "VI");
        assert_eq!(guidelines_of(&translation), "");
    }

    #[test]
    fn keeps_separate_guidelines_per_target() {
        let (host, novel_id, _) = translated_novel();

        let vietnamese = save_guidelines(&host, novel_id, "VI", "dùng văn phong cổ");
        let english = save_guidelines(&host, novel_id, "EN", "use plain words");
        let repeated = save_guidelines(&host, novel_id, "VI", "dùng văn phong cổ");

        assert_eq!(vietnamese, json!(true));
        assert_eq!(english, json!(true));
        assert_eq!(repeated, json!(false));
        let vi = translation_of(&host, novel_id, "VI");
        let en = translation_of(&host, novel_id, "EN");
        assert_eq!(guidelines_of(&vi), "dùng văn phong cổ");
        assert_eq!(guidelines_of(&en), "use plain words");
    }

    #[test]
    fn rejects_the_original_language_as_target() {
        let (host, novel_id, _) = translated_novel();

        let result = host.invoke(
            "novel_translation_guidelines_save",
            json!({ "novelId": novel_id, "target": "ZH", "text": "x" }),
        );

        assert_eq!(code_of(result), "invalid_input");
    }
}

mod novel_translation_note_save {
    use super::*;

    #[test]
    fn raises_a_note_warning_for_text() {
        let (host, novel_id, chapter_id) = translated_novel();

        let chapter = save_note(&host, novel_id, &chapter_id, "  check tone ").unwrap();

        assert_eq!(chapter["paragraphs"][0]["note"], "check tone");
        assert_eq!(
            translation_of(&host, novel_id, "VI")["warnings"],
            json!([warning_of("note", &chapter_id, None)])
        );
    }

    #[test]
    fn clears_the_note_warning_with_empty_text() {
        let (host, novel_id, chapter_id) = translated_novel();
        save_note(&host, novel_id, &chapter_id, "check tone").unwrap();

        let chapter = save_note(&host, novel_id, &chapter_id, "").unwrap();

        assert_eq!(chapter["paragraphs"][0]["note"], "");
        assert_eq!(translation_of(&host, novel_id, "VI")["warnings"], json!([]));
    }

    #[test]
    fn treats_blank_text_as_no_note() {
        let (host, novel_id, chapter_id) = translated_novel();
        save_note(&host, novel_id, &chapter_id, "check tone").unwrap();

        save_note(&host, novel_id, &chapter_id, " \n ").unwrap();

        assert_eq!(translation_of(&host, novel_id, "VI")["warnings"], json!([]));
    }

    #[test]
    fn keeps_the_note_on_one_target_only() {
        let (host, novel_id, chapter_id) = translated_novel();

        save_note(&host, novel_id, &chapter_id, "check tone").unwrap();

        assert_eq!(translation_of(&host, novel_id, "EN")["warnings"], json!([]));
        let english = translation_of(&host, novel_id, "EN");
        let paragraph = &english["chapters"][chapter_id.as_str()]["paragraphs"][0];
        assert_eq!(paragraph["note"], "");
        assert_eq!(paragraph["text"], ENGLISH.content);
    }

    #[test]
    fn rejects_a_paragraph_outside_the_chapter() {
        let (host, novel_id, chapter_id) = translated_novel();

        let result = host.invoke(
            "novel_translation_note_save",
            json!({
                "novelId": novel_id,
                "target": "VI",
                "chapterId": chapter_id,
                "n": 2,
                "text": "x",
            }),
        );

        assert_eq!(code_of(result), "invalid_input");
    }
}

mod novel_translation_passage_dismiss {
    use super::*;

    #[test]
    fn clears_the_source_warning_keeping_the_text() {
        let (host, novel_id, chapter_id) = translated_novel();
        edit_original(&host, novel_id, &chapter_id, "这是修改后的内容");
        let hash = original_hash(&host, novel_id, &chapter_id);

        let chapter = dismiss_passage(&host, novel_id, &chapter_id).unwrap();

        assert_eq!(chapter["paragraphs"][0]["text"], VIETNAMESE.content);
        assert_eq!(chapter["paragraphs"][0]["originalHashcheck"], hash);
        assert_eq!(translation_of(&host, novel_id, "VI")["warnings"], json!([]));
    }

    #[test]
    fn leaves_the_other_target_flagged() {
        let (host, novel_id, chapter_id) = translated_novel();
        edit_original(&host, novel_id, &chapter_id, "这是修改后的内容");

        dismiss_passage(&host, novel_id, &chapter_id).unwrap();

        assert_eq!(
            translation_of(&host, novel_id, "EN")["warnings"],
            json!([warning_of("source", &chapter_id, None)])
        );
    }

    #[test]
    fn rejects_a_chapter_without_translation() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_mockup(&host));
        let chapter_id = chapter_id_at(&chapters_of(&host, novel_id), 0);

        let result = dismiss_passage(&host, novel_id, &chapter_id);

        assert_eq!(code_of(result), "not_found");
    }
}

mod novel_translation_passage_save {
    use super::*;

    #[test]
    fn clears_the_source_warning_after_editing_original() {
        let (host, novel_id, chapter_id) = translated_novel();
        edit_original(&host, novel_id, &chapter_id, "这是修改后的内容");
        let before = translation_of(&host, novel_id, "VI");
        assert_eq!(kinds_of(&before), ["source"]);
        let hash = original_hash(&host, novel_id, &chapter_id);

        let chapter = save_passage(&host, novel_id, &chapter_id, "nội dung đã sửa").unwrap();

        assert_eq!(
            chapter,
            json!({
                "title": VIETNAMESE.title,
                "paragraphs": [{
                    "n": 1,
                    "originalHashcheck": hash,
                    "text": "nội dung đã sửa",
                    "note": "",
                }],
            })
        );
        assert_eq!(translation_of(&host, novel_id, "VI")["warnings"], json!([]));
    }

    #[test]
    fn stores_the_text_for_the_next_read() {
        let (host, novel_id, chapter_id) = translated_novel();

        save_passage(&host, novel_id, &chapter_id, "nội dung mới").unwrap();

        let translation = translation_of(&host, novel_id, "VI");
        let paragraph = &translation["chapters"][chapter_id.as_str()]["paragraphs"][0];
        assert_eq!(paragraph["text"], "nội dung mới");
    }

    #[test]
    fn joins_multiple_lines_into_one_paragraph() {
        let (host, novel_id, chapter_id) = translated_novel();

        let chapter = save_passage(&host, novel_id, &chapter_id, " một \n hai ").unwrap();

        assert_eq!(chapter["paragraphs"][0]["text"], "một hai");
    }

    #[test]
    fn keeps_the_note_of_the_passage() {
        let (host, novel_id, chapter_id) = translated_novel();
        save_note(&host, novel_id, &chapter_id, "check tone").unwrap();

        let chapter = save_passage(&host, novel_id, &chapter_id, "nội dung mới").unwrap();

        assert_eq!(chapter["paragraphs"][0]["note"], "check tone");
    }

    #[test]
    fn leaves_the_other_target_untouched() {
        let (host, novel_id, chapter_id) = translated_novel();

        save_passage(&host, novel_id, &chapter_id, "nội dung mới").unwrap();

        let english = translation_of(&host, novel_id, "EN");
        let paragraph = &english["chapters"][chapter_id.as_str()]["paragraphs"][0];
        assert_eq!(paragraph["text"], ENGLISH.content);
    }

    #[test]
    fn rejects_empty_text() {
        let (host, novel_id, chapter_id) = translated_novel();

        let result = save_passage(&host, novel_id, &chapter_id, " \n ");

        assert_eq!(code_of(result), "invalid_input");
    }

    #[test]
    fn rejects_a_paragraph_outside_the_chapter() {
        let (host, novel_id, chapter_id) = translated_novel();

        for n in [0, 2] {
            let result = host.invoke(
                "novel_translation_passage_save",
                json!({
                    "novelId": novel_id,
                    "target": "VI",
                    "chapterId": chapter_id,
                    "n": n,
                    "text": "x",
                }),
            );

            assert_eq!(code_of(result), "invalid_input");
        }
    }

    #[test]
    fn rejects_a_chapter_without_translation() {
        let (host, _) = workspace_host();
        let novel_id = novel_id_of(&import_mockup(&host));
        let chapter_id = chapter_id_at(&chapters_of(&host, novel_id), 0);

        let result = save_passage(&host, novel_id, &chapter_id, "x");

        assert_eq!(code_of(result), "not_found");
    }

    #[test]
    fn rejects_an_unknown_chapter() {
        let (host, novel_id, _) = translated_novel();

        let result = save_passage(&host, novel_id, "missing", "x");

        assert_eq!(code_of(result), "not_found");
    }
}
