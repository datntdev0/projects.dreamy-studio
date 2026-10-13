use crate::features::library::images::IMAGE_MAX_BYTES;
use crate::testing::host::CommandHost;
use crate::testing::library::assign_collection;
use crate::testing::library::collection_id_of;
use crate::testing::library::create_collection;
use crate::testing::library::create_prompt;
use crate::testing::library::create_voice;
use crate::testing::library::id_of;
use crate::testing::library::names_of;
use crate::testing::library::png_bytes;
use crate::testing::library::preset_voice_input;
use crate::testing::library::prompt_input;
use crate::testing::library::pronunciation_rules;
use crate::testing::library::speak;
use crate::testing::library::tags_of;
use crate::testing::library::upload_image;
use crate::testing::library::upload_input;
use crate::testing::library::wav_bytes;
use crate::testing::library::write_asset;
use crate::testing::library::write_sparse_asset;
use crate::testing::novels::code_of;
use crate::testing::novels::workspace_host;
use serde_json::Value;
use serde_json::json;

const COLLECTION_DESCRIPTION_LIMIT: usize = 500;
const COLLECTION_NAME_LIMIT: usize = 80;
const PROMPT_NAME_LIMIT: usize = 120;
const PROMPT_TEXT_LIMIT: usize = 256 * 1024;
const PRONUNCIATION_NOTE_LIMIT: usize = 500;
const PRONUNCIATION_TERM_LIMIT: usize = 120;
const RECORDING_TOO_LONG_MS: i64 = 31_000;
const TAG_LIMIT: usize = 12;

fn count_of(collection: &Value, kind: &str) -> i64 {
    collection["counts"][kind].as_i64().unwrap()
}

fn create_pronunciation(host: &CommandHost, term: &str, pronunciation: &str) -> Value {
    host.invoke(
        "library_pronunciation_create",
        json!({ "input": { "term": term, "pronunciation": pronunciation, "caseSensitive": false } }),
    )
    .unwrap()
}

fn list_of(host: &CommandHost, command: &str) -> Value {
    host.invoke(command, json!({})).unwrap()
}

fn listed_count(host: &CommandHost, command: &str) -> usize {
    list_of(host, command).as_array().unwrap().len()
}

fn numbered_tags(count: usize) -> Vec<String> {
    (1..=count).map(|index| format!("tag-{index:02}")).collect()
}

fn prompt_with_tags(host: &CommandHost, name: &str, tags: &[String]) -> Result<Value, Value> {
    host.invoke(
        "library_prompt_create",
        json!({ "input": prompt_input(name, "A calm forest at dawn", &tag_refs(tags)) }),
    )
}

fn pronunciation_scoped_to(host: &CommandHost, id: i64, voice_ids: &[i64]) -> Value {
    host.invoke(
        "library_pronunciation_update",
        json!({ "id": id, "patch": { "scope": "voices", "voiceIds": voice_ids } }),
    )
    .unwrap()
}

fn summary_of(host: &CommandHost) -> Value {
    host.invoke("library_summary", json!({})).unwrap()
}

fn tag_entry(host: &CommandHost, name: &str) -> Value {
    list_of(host, "library_tag_list")
        .as_array()
        .unwrap()
        .iter()
        .find(|entry| entry["tag"] == name)
        .cloned()
        .unwrap_or(Value::Null)
}

fn tag_refs(tags: &[String]) -> Vec<&str> {
    tags.iter().map(String::as_str).collect()
}

fn voice_with(host: &CommandHost, overrides: Value) -> Result<Value, Value> {
    let mut input = preset_voice_input("Narrator");
    for (key, value) in overrides.as_object().unwrap() {
        input[key] = value.clone();
    }
    host.invoke("library_voice_create", json!({ "input": input }))
}

mod library_collection {
    use super::*;

    #[test]
    fn creates_a_trimmed_collection_with_empty_counts() {
        let (host, _) = workspace_host();

        let created = host
            .invoke(
                "library_collection_create",
                json!({ "input": { "name": "  Forest  ", "description": " Green things " } }),
            )
            .unwrap();

        assert_eq!(created["name"], "Forest");
        assert_eq!(created["description"], "Green things");
        assert_eq!(created["counts"]["image"], 0);
        assert_eq!(created["counts"]["prompt"], 0);
        assert_eq!(listed_count(&host, "library_collection_list"), 1);
    }

    #[test]
    fn rejects_blank_and_oversized_names_and_descriptions() {
        let (host, _) = workspace_host();
        let too_long_name = "n".repeat(COLLECTION_NAME_LIMIT + 1);
        let too_long_description = "d".repeat(COLLECTION_DESCRIPTION_LIMIT + 1);

        for input in [
            json!({ "name": "   " }),
            json!({ "name": too_long_name }),
            json!({ "name": "Valid", "description": too_long_description }),
        ] {
            let result = host.invoke("library_collection_create", json!({ "input": input }));

            assert_eq!(code_of(result), "invalid_input");
        }
        assert_eq!(listed_count(&host, "library_collection_list"), 0);
    }

    #[test]
    fn rejects_a_duplicate_name_on_create_and_on_rename() {
        let (host, _) = workspace_host();
        create_collection(&host, "Forest");
        let other = create_collection(&host, "Ocean");

        let duplicate = host.invoke(
            "library_collection_create",
            json!({ "input": { "name": "Forest" } }),
        );
        let renamed = host.invoke(
            "library_collection_update",
            json!({ "id": id_of(&other), "patch": { "name": "Forest" } }),
        );

        assert_eq!(code_of(duplicate), "collection_exists");
        assert_eq!(code_of(renamed), "collection_exists");
    }

    #[test]
    fn updates_name_and_description_independently() {
        let (host, _) = workspace_host();
        let created = create_collection(&host, "Forest");
        let id = id_of(&created);

        let renamed = host
            .invoke(
                "library_collection_update",
                json!({ "id": id, "patch": { "name": "Woods" } }),
            )
            .unwrap();
        let described = host
            .invoke(
                "library_collection_update",
                json!({ "id": id, "patch": { "description": "Tall trees" } }),
            )
            .unwrap();

        assert_eq!(renamed["name"], "Woods");
        assert_eq!(described["name"], "Woods");
        assert_eq!(described["description"], "Tall trees");
    }

    #[test]
    fn reports_a_missing_collection_on_update_and_delete() {
        let (host, _) = workspace_host();

        let updated = host.invoke(
            "library_collection_update",
            json!({ "id": 999, "patch": { "name": "Ghost" } }),
        );
        let deleted = host.invoke("library_collection_delete", json!({ "id": 999 }));

        assert_eq!(code_of(updated), "collection_not_found");
        assert_eq!(code_of(deleted), "collection_not_found");
    }

    #[test]
    fn counts_assets_of_every_kind_per_collection() {
        let (host, _) = workspace_host();
        let collection = collection_id_of(&create_collection(&host, "Mixed"));
        let prompt = id_of(&create_prompt(&host, "Intro", &[]));
        let voice = id_of(&create_voice(&host, "Narrator"));
        assign_collection(&host, "library_prompt_update", prompt, collection);
        assign_collection(&host, "library_voice_update", voice, collection);
        upload_image(&host, "cover.png", upload_input(Some(collection), &[])).unwrap();

        let listed = list_of(&host, "library_collection_list");

        let mixed = &listed[0];
        assert_eq!(count_of(mixed, "image"), 1);
        assert_eq!(count_of(mixed, "prompt"), 1);
        assert_eq!(count_of(mixed, "voice"), 1);
        assert_eq!(count_of(mixed, "sound"), 0);
    }

    #[test]
    fn deleting_a_collection_unfiles_its_assets() {
        let (host, _) = workspace_host();
        let collection = collection_id_of(&create_collection(&host, "Forest"));
        let prompt = id_of(&create_prompt(&host, "Intro", &[]));
        let voice = id_of(&create_voice(&host, "Narrator"));
        assign_collection(&host, "library_prompt_update", prompt, collection);
        assign_collection(&host, "library_voice_update", voice, collection);
        let image = upload_image(&host, "cover.png", upload_input(Some(collection), &[])).unwrap();

        let unlinked = host
            .invoke("library_collection_delete", json!({ "id": collection }))
            .unwrap();

        assert_eq!(unlinked, 3);
        assert_eq!(listed_count(&host, "library_collection_list"), 0);
        let images = list_of(&host, "library_image_list");
        assert_eq!(images[0]["id"], image["id"]);
        assert!(images[0]["collectionId"].is_null());
        let summary = summary_of(&host);
        assert_eq!(summary["assets"]["prompt"], 1);
        assert_eq!(summary["unfiled"]["prompt"], 1);
        assert_eq!(summary["unfiled"]["voice"], 1);
        assert_eq!(summary["unfiled"]["image"], 1);
    }
}

mod library_image {
    use super::*;

    #[test]
    fn uploads_an_image_with_metadata_and_tags() {
        let (host, _) = workspace_host();
        let collection = collection_id_of(&create_collection(&host, "Forest"));

        let image = upload_image(
            &host,
            "cover.png",
            upload_input(Some(collection), &["Sci Fi", "#Mood", "sci-fi"]),
        )
        .unwrap();

        assert_eq!(image["name"], "cover.png");
        assert_eq!(image["ext"], "png");
        assert_eq!(image["width"], 4);
        assert_eq!(image["height"], 3);
        assert_eq!(image["rights"], "own");
        assert_eq!(image["collectionId"], collection);
        assert_eq!(tags_of(&image), ["mood", "sci-fi"]);
        assert_eq!(listed_count(&host, "library_image_list"), 1);
    }

    #[test]
    fn serves_the_original_and_the_thumbnail_as_data_urls() {
        let (host, _) = workspace_host();
        let id = id_of(&upload_image(&host, "cover.png", upload_input(None, &[])).unwrap());

        let original = host
            .invoke("library_image_read", json!({ "id": id }))
            .unwrap();
        let thumb = host
            .invoke("library_image_thumb", json!({ "id": id }))
            .unwrap();

        assert!(
            original
                .as_str()
                .unwrap()
                .starts_with("data:image/png;base64,")
        );
        assert!(
            thumb
                .as_str()
                .unwrap()
                .starts_with("data:image/png;base64,")
        );
    }

    #[test]
    fn numbers_a_second_upload_with_the_same_name() {
        let (host, _) = workspace_host();

        upload_image(&host, "cover.png", upload_input(None, &[])).unwrap();
        let second = upload_image(&host, "cover.png", upload_input(None, &[])).unwrap();

        assert_eq!(second["name"], "cover (2).png");
    }

    #[test]
    fn rejects_content_that_does_not_match_the_extension() {
        let (host, _) = workspace_host();
        let path = write_asset(&host, "fake.png", b"this is not an image");

        let result = host.invoke(
            "library_image_upload",
            json!({ "path": path.to_string_lossy(), "input": upload_input(None, &[]) }),
        );

        assert_eq!(code_of(result), "image_unreadable");
        assert_eq!(listed_count(&host, "library_image_list"), 0);
    }

    #[test]
    fn rejects_an_unsupported_extension() {
        let (host, _) = workspace_host();
        let path = write_asset(&host, "notes.txt", b"hello");

        let result = host.invoke(
            "library_image_upload",
            json!({ "path": path.to_string_lossy(), "input": upload_input(None, &[]) }),
        );

        assert_eq!(code_of(result), "image_unsupported");
    }

    #[test]
    fn rejects_unknown_collection_without_a_row() {
        let (host, _) = workspace_host();

        let result = upload_image(&host, "cover.png", upload_input(Some(999), &[]));

        assert_eq!(code_of(result), "collection_not_found");
        assert_eq!(listed_count(&host, "library_image_list"), 0);
    }

    #[test]
    fn rejects_more_tags_than_the_limit() {
        let (host, _) = workspace_host();
        let tags = numbered_tags(TAG_LIMIT + 1);

        let result = upload_image(&host, "cover.png", upload_input(None, &tag_refs(&tags)));

        assert_eq!(code_of(result), "tag_limit");
        assert_eq!(listed_count(&host, "library_image_list"), 0);
    }

    #[test]
    fn inspect_flags_unusable_files() {
        let (host, _) = workspace_host();
        let empty = write_asset(&host, "empty.png", b"");
        let text = write_asset(&host, "notes.txt", b"hello");
        let huge = write_sparse_asset(&host, "huge.png", IMAGE_MAX_BYTES as u64 + 1);
        let missing = host.root().join("assets").join("missing.png");
        let paths: Vec<String> = [empty, text, huge, missing]
            .iter()
            .map(|path| path.to_string_lossy().into_owned())
            .collect();

        let checks = host
            .invoke("library_image_inspect", json!({ "paths": paths }))
            .unwrap();

        let codes: Vec<&str> = checks
            .as_array()
            .unwrap()
            .iter()
            .map(|check| check["code"].as_str().unwrap())
            .collect();
        assert_eq!(codes, ["empty", "unsupported", "too_large", "not_found"]);
        assert!(
            checks
                .as_array()
                .unwrap()
                .iter()
                .all(|check| check["status"] == "error")
        );
    }

    #[test]
    fn inspect_warns_about_a_name_already_in_the_library() {
        let (host, _) = workspace_host();
        upload_image(&host, "cover.png", upload_input(None, &[])).unwrap();
        let known = write_asset(&host, "cover.png", &png_bytes(2, 2));
        let fresh = write_asset(&host, "fresh.png", &png_bytes(2, 2));

        let checks = host
            .invoke(
                "library_image_inspect",
                json!({ "paths": [known.to_string_lossy(), fresh.to_string_lossy()] }),
            )
            .unwrap();

        assert_eq!(checks[0]["status"], "warn");
        assert_eq!(checks[0]["code"], "duplicate_name");
        assert_eq!(checks[1]["status"], "ok");
        assert!(checks[1].get("code").is_none());
    }

    #[test]
    fn updates_name_rights_collection_and_tags() {
        let (host, _) = workspace_host();
        let collection = collection_id_of(&create_collection(&host, "Forest"));
        upload_image(&host, "taken.png", upload_input(None, &[])).unwrap();
        let id = id_of(&upload_image(&host, "cover.png", upload_input(None, &["old"])).unwrap());

        let updated = host
            .invoke(
                "library_image_update",
                json!({
                    "id": id,
                    "patch": {
                        "name": "taken.png",
                        "rights": "licensed",
                        "collectionId": collection,
                        "tags": ["New"],
                    },
                }),
            )
            .unwrap();

        assert_eq!(updated["name"], "taken (2).png");
        assert_eq!(updated["rights"], "licensed");
        assert_eq!(updated["collectionId"], collection);
        assert_eq!(tags_of(&updated), ["new"]);
    }

    #[test]
    fn keeps_collection_unless_patch_nulls_it() {
        let (host, _) = workspace_host();
        let collection = collection_id_of(&create_collection(&host, "Forest"));
        let image = upload_image(&host, "cover.png", upload_input(Some(collection), &[])).unwrap();
        let id = id_of(&image);

        let renamed = host
            .invoke(
                "library_image_update",
                json!({ "id": id, "patch": { "name": "renamed.png" } }),
            )
            .unwrap();
        let unfiled = host
            .invoke(
                "library_image_update",
                json!({ "id": id, "patch": { "collectionId": null } }),
            )
            .unwrap();

        assert_eq!(renamed["collectionId"], collection);
        assert!(unfiled["collectionId"].is_null());
    }

    #[test]
    fn rejects_updates_to_a_missing_image_or_collection() {
        let (host, _) = workspace_host();
        let id = id_of(&upload_image(&host, "cover.png", upload_input(None, &[])).unwrap());

        let missing_image = host.invoke(
            "library_image_update",
            json!({ "id": 999, "patch": { "name": "x.png" } }),
        );
        let missing_collection = host.invoke(
            "library_image_update",
            json!({ "id": id, "patch": { "collectionId": 999 } }),
        );

        assert_eq!(code_of(missing_image), "image_not_found");
        assert_eq!(code_of(missing_collection), "collection_not_found");
    }

    #[test]
    fn deletes_the_image_its_files_and_its_tags() {
        let (host, _) = workspace_host();
        let id = id_of(&upload_image(&host, "cover.png", upload_input(None, &["solo"])).unwrap());

        let deleted = host
            .invoke("library_image_delete", json!({ "ids": [id, 999] }))
            .unwrap();

        assert_eq!(deleted, 1);
        assert_eq!(listed_count(&host, "library_image_list"), 0);
        assert!(tag_entry(&host, "solo").is_null());
        let read = host.invoke("library_image_read", json!({ "id": id }));
        assert_eq!(code_of(read), "image_not_found");
    }
}

mod library_prompt {
    use super::*;

    #[test]
    fn creates_a_prompt_with_normalized_fields() {
        let (host, _) = workspace_host();

        let created = host
            .invoke(
                "library_prompt_create",
                json!({ "input": prompt_input("  Intro  ", "\u{feff}  line one\r\nline two  \n", &["Mood"]) }),
            )
            .unwrap();

        assert_eq!(created["name"], "Intro");
        assert_eq!(created["text"], "line one\nline two");
        assert_eq!(created["size"], "line one\nline two".len());
        assert_eq!(created["kind"], "general");
        assert_eq!(tags_of(&created), ["mood"]);
    }

    #[test]
    fn rejects_empty_text_blank_name_and_oversized_input() {
        let (host, _) = workspace_host();
        let long_name = "n".repeat(PROMPT_NAME_LIMIT + 1);
        let long_text = "t".repeat(PROMPT_TEXT_LIMIT + 1);

        for (input, code) in [
            (prompt_input("Intro", " \r\n ", &[]), "prompt_empty"),
            (prompt_input("  ", "text", &[]), "prompt_name_invalid"),
            (prompt_input(&long_name, "text", &[]), "prompt_name_invalid"),
            (prompt_input("Intro", &long_text, &[]), "prompt_too_large"),
        ] {
            let result = host.invoke("library_prompt_create", json!({ "input": input }));

            assert_eq!(code_of(result), code);
        }
        assert_eq!(listed_count(&host, "library_prompt_list"), 0);
    }

    #[test]
    fn numbers_prompts_that_share_a_name_ignoring_case() {
        let (host, _) = workspace_host();

        create_prompt(&host, "Intro", &[]);
        let second = create_prompt(&host, "intro", &[]);
        let third = create_prompt(&host, "Intro", &[]);

        assert_eq!(second["name"], "intro (2)");
        assert_eq!(third["name"], "Intro (3)");
    }

    #[test]
    fn lists_the_newest_prompt_first() {
        let (host, _) = workspace_host();
        create_prompt(&host, "First", &[]);
        create_prompt(&host, "Second", &[]);

        let listed = list_of(&host, "library_prompt_list");

        assert_eq!(names_of(&listed), ["Second", "First"]);
    }

    #[test]
    fn updates_text_kind_rights_and_tags() {
        let (host, _) = workspace_host();
        let id = id_of(&create_prompt(&host, "Intro", &["old"]));

        let updated = host
            .invoke(
                "library_prompt_update",
                json!({
                    "id": id,
                    "patch": { "text": " brand new text ", "kind": "image", "rights": "free", "tags": ["fresh"] },
                }),
            )
            .unwrap();

        assert_eq!(updated["text"], "brand new text");
        assert_eq!(updated["size"], "brand new text".len());
        assert_eq!(updated["kind"], "image");
        assert_eq!(updated["rights"], "free");
        assert_eq!(tags_of(&updated), ["fresh"]);
    }

    #[test]
    fn keeps_the_stored_text_when_an_update_is_rejected() {
        let (host, _) = workspace_host();
        let id = id_of(&create_prompt(&host, "Intro", &[]));

        let result = host.invoke(
            "library_prompt_update",
            json!({ "id": id, "patch": { "text": "   " } }),
        );

        assert_eq!(code_of(result), "prompt_empty");
        assert_eq!(
            list_of(&host, "library_prompt_list")[0]["text"],
            "A calm forest at dawn"
        );
    }

    #[test]
    fn renames_with_number_only_when_name_is_taken() {
        let (host, _) = workspace_host();
        create_prompt(&host, "Taken", &[]);
        let id = id_of(&create_prompt(&host, "Mine", &[]));

        let same = host
            .invoke(
                "library_prompt_update",
                json!({ "id": id, "patch": { "name": "Mine" } }),
            )
            .unwrap();
        let taken = host
            .invoke(
                "library_prompt_update",
                json!({ "id": id, "patch": { "name": "Taken" } }),
            )
            .unwrap();

        assert_eq!(same["name"], "Mine");
        assert_eq!(taken["name"], "Taken (2)");
    }

    #[test]
    fn reports_a_missing_prompt_on_update() {
        let (host, _) = workspace_host();

        let result = host.invoke(
            "library_prompt_update",
            json!({ "id": 999, "patch": { "name": "Ghost" } }),
        );

        assert_eq!(code_of(result), "prompt_not_found");
    }

    #[test]
    fn deletes_prompts_with_tags_ignoring_unknown_ids() {
        let (host, _) = workspace_host();
        let id = id_of(&create_prompt(&host, "Intro", &["solo"]));

        let deleted = host
            .invoke("library_prompt_delete", json!({ "ids": [id, 999] }))
            .unwrap();

        assert_eq!(deleted, 1);
        assert_eq!(listed_count(&host, "library_prompt_list"), 0);
        assert!(tag_entry(&host, "solo").is_null());
    }
}

mod library_pronunciation {
    use super::*;

    #[test]
    fn creates_an_enabled_global_entry_with_trimmed_text() {
        let (host, _) = workspace_host();

        let created = host
            .invoke(
                "library_pronunciation_create",
                json!({ "input": { "term": "  Dreamy ", "pronunciation": " dree-mee ", "caseSensitive": true } }),
            )
            .unwrap();

        assert_eq!(created["term"], "Dreamy");
        assert_eq!(created["pronunciation"], "dree-mee");
        assert_eq!(created["note"], "");
        assert_eq!(created["caseSensitive"], true);
        assert_eq!(created["enabled"], true);
        assert_eq!(created["scope"], "global");
        assert!(created["voiceIds"].as_array().unwrap().is_empty());
    }

    #[test]
    fn rejects_blank_and_oversized_fields() {
        let (host, _) = workspace_host();
        let long_term = "t".repeat(PRONUNCIATION_TERM_LIMIT + 1);
        let long_note = "n".repeat(PRONUNCIATION_NOTE_LIMIT + 1);

        for input in [
            json!({ "term": " ", "pronunciation": "x", "caseSensitive": false }),
            json!({ "term": "x", "pronunciation": " ", "caseSensitive": false }),
            json!({ "term": long_term, "pronunciation": "x", "caseSensitive": false }),
            json!({ "term": "x", "pronunciation": "y", "note": long_note, "caseSensitive": false }),
        ] {
            let result = host.invoke("library_pronunciation_create", json!({ "input": input }));

            assert_eq!(code_of(result), "pronunciation_invalid");
        }
        assert_eq!(listed_count(&host, "library_pronunciation_list"), 0);
    }

    #[test]
    fn lists_the_newest_entry_first() {
        let (host, _) = workspace_host();
        create_pronunciation(&host, "first", "one");
        create_pronunciation(&host, "second", "two");

        let listed = list_of(&host, "library_pronunciation_list");

        let terms: Vec<&str> = listed
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| entry["term"].as_str().unwrap())
            .collect();
        assert_eq!(terms, ["second", "first"]);
    }

    #[test]
    fn updates_fields_and_ignores_unknown_voice_ids() {
        let (host, _) = workspace_host();
        let voice = id_of(&create_voice(&host, "Narrator"));
        let id = id_of(&create_pronunciation(&host, "Dreamy", "dree-mee"));

        let updated = host
            .invoke(
                "library_pronunciation_update",
                json!({
                    "id": id,
                    "patch": {
                        "term": " Dream ",
                        "enabled": false,
                        "scope": "voices",
                        "voiceIds": [voice, 999],
                    },
                }),
            )
            .unwrap();

        assert_eq!(updated["term"], "Dream");
        assert_eq!(updated["pronunciation"], "dree-mee");
        assert_eq!(updated["enabled"], false);
        assert_eq!(updated["scope"], "voices");
        assert_eq!(updated["voiceIds"], json!([voice]));
    }

    #[test]
    fn rejects_an_invalid_patch_and_keeps_entry() {
        let (host, _) = workspace_host();
        let id = id_of(&create_pronunciation(&host, "Dreamy", "dree-mee"));

        let result = host.invoke(
            "library_pronunciation_update",
            json!({ "id": id, "patch": { "term": "  " } }),
        );

        assert_eq!(code_of(result), "pronunciation_invalid");
        assert_eq!(
            list_of(&host, "library_pronunciation_list")[0]["term"],
            "Dreamy"
        );
    }

    #[test]
    fn reports_a_missing_entry_on_update() {
        let (host, _) = workspace_host();

        let result = host.invoke(
            "library_pronunciation_update",
            json!({ "id": 999, "patch": { "enabled": false } }),
        );

        assert_eq!(code_of(result), "pronunciation_not_found");
    }

    #[test]
    fn deletes_an_entry_once() {
        let (host, _) = workspace_host();
        let id = id_of(&create_pronunciation(&host, "Dreamy", "dree-mee"));

        let first = host
            .invoke("library_pronunciation_delete", json!({ "id": id }))
            .unwrap();
        let second = host
            .invoke("library_pronunciation_delete", json!({ "id": id }))
            .unwrap();

        assert_eq!(first, 1);
        assert_eq!(second, 0);
    }

    #[test]
    fn voice_rules_mix_global_and_own_enabled_entries() {
        let (host, _) = workspace_host();
        let voice = id_of(&create_voice(&host, "Narrator"));
        let other = id_of(&create_voice(&host, "Villain"));
        let global = id_of(&create_pronunciation(&host, "alpha", "one"));
        let own = id_of(&create_pronunciation(&host, "beta", "two"));
        let others = id_of(&create_pronunciation(&host, "gamma", "three"));
        let disabled = id_of(&create_pronunciation(&host, "delta", "four"));
        pronunciation_scoped_to(&host, own, &[voice]);
        pronunciation_scoped_to(&host, others, &[other]);
        host.invoke(
            "library_pronunciation_update",
            json!({ "id": disabled, "patch": { "enabled": false } }),
        )
        .unwrap();

        let rules = pronunciation_rules(&host, voice);

        let ids: Vec<i64> = rules.iter().map(|rule| rule.id).collect();
        assert_eq!(ids, [global, own]);
        assert!(!rules[0].voice_specific);
        assert!(rules[1].voice_specific);
    }

    #[test]
    fn speaking_replaces_whole_words_ignoring_case() {
        let (host, _) = workspace_host();
        let voice = id_of(&create_voice(&host, "Narrator"));
        create_pronunciation(&host, "cat", "kitty");

        let spoken = speak(&host, voice, "The Cat chased concatenate cats");

        assert_eq!(spoken.text, "The kitty chased concatenate cats");
        assert_eq!(spoken.swaps.len(), 1);
        assert_eq!(spoken.swaps[0].original, "Cat");
        assert_eq!(spoken.swaps[0].spoken, "kitty");
    }

    #[test]
    fn speaking_honors_case_sensitive_entries() {
        let (host, _) = workspace_host();
        let voice = id_of(&create_voice(&host, "Narrator"));
        let id = id_of(&create_pronunciation(&host, "Rust", "russ-t"));
        host.invoke(
            "library_pronunciation_update",
            json!({ "id": id, "patch": { "caseSensitive": true } }),
        )
        .unwrap();

        let spoken = speak(&host, voice, "Rust and rust");

        assert_eq!(spoken.text, "russ-t and rust");
    }

    #[test]
    fn speaking_prefers_voice_entry_then_longest_match() {
        let (host, _) = workspace_host();
        let voice = id_of(&create_voice(&host, "Narrator"));
        create_pronunciation(&host, "New York", "nyu yawk");
        create_pronunciation(&host, "New", "noo");
        let own = id_of(&create_pronunciation(&host, "York", "yoark"));
        pronunciation_scoped_to(&host, own, &[voice]);

        let spoken = speak(&host, voice, "New York and New Jersey");

        assert_eq!(spoken.text, "nyu yawk and noo Jersey");
    }

    #[test]
    fn speaking_without_rules_returns_the_text_untouched() {
        let (host, _) = workspace_host();
        let voice = id_of(&create_voice(&host, "Narrator"));

        let spoken = speak(&host, voice, "Nothing to swap");

        assert_eq!(spoken.text, "Nothing to swap");
        assert!(spoken.swaps.is_empty());
    }

    #[test]
    fn deleting_a_voice_detaches_it_from_scoped_entries() {
        let (host, _) = workspace_host();
        let voice = id_of(&create_voice(&host, "Narrator"));
        let id = id_of(&create_pronunciation(&host, "Dreamy", "dree-mee"));
        pronunciation_scoped_to(&host, id, &[voice]);

        host.invoke("library_voice_delete", json!({ "ids": [voice] }))
            .unwrap();

        let listed = list_of(&host, "library_pronunciation_list");
        assert!(listed[0]["voiceIds"].as_array().unwrap().is_empty());
    }
}

mod library_sound {
    use super::*;

    #[test]
    fn uploads_a_wav_with_analysed_audio_metadata() {
        let (host, _) = workspace_host();
        let path = write_asset(&host, "tone.wav", &wav_bytes());

        let sound = host
            .invoke(
                "library_sound_upload",
                json!({ "path": path.to_string_lossy(), "input": upload_input(None, &["Ambient"]) }),
            )
            .unwrap();

        assert_eq!(sound["name"], "tone.wav");
        assert_eq!(sound["ext"], "wav");
        assert_eq!(sound["sampleRate"], 8000);
        assert_eq!(sound["channels"], 1);
        assert_eq!(sound["durationMs"], 100);
        assert_eq!(tags_of(&sound), ["ambient"]);
        assert_eq!(summary_of(&host)["assets"]["sound"], 1);
    }

    #[test]
    fn rejects_a_file_that_cannot_be_decoded() {
        let (host, _) = workspace_host();
        let path = write_asset(&host, "broken.wav", b"not really audio");

        let result = host.invoke(
            "library_sound_upload",
            json!({ "path": path.to_string_lossy(), "input": upload_input(None, &[]) }),
        );

        assert_eq!(code_of(result), "sound_unreadable");
        assert_eq!(listed_count(&host, "library_sound_list"), 0);
    }

    #[test]
    fn deleting_a_sound_removes_it_from_the_library() {
        let (host, _) = workspace_host();
        let path = write_asset(&host, "tone.wav", &wav_bytes());
        let sound = host
            .invoke(
                "library_sound_upload",
                json!({ "path": path.to_string_lossy(), "input": upload_input(None, &[]) }),
            )
            .unwrap();

        let deleted = host
            .invoke("library_sound_delete", json!({ "ids": [id_of(&sound)] }))
            .unwrap();

        assert_eq!(deleted, 1);
        assert_eq!(listed_count(&host, "library_sound_list"), 0);
        assert_eq!(summary_of(&host)["assets"]["sound"], 0);
    }
}

mod library_summary {
    use super::*;

    #[test]
    fn commands_fail_without_an_open_workspace() {
        let host = CommandHost::new(Vec::new());
        host.manage_novel_services();

        let summary = host.invoke("library_summary", json!({}));
        let created = host.invoke(
            "library_collection_create",
            json!({ "input": { "name": "Forest" } }),
        );

        assert_eq!(code_of(summary), "no_workspace");
        assert_eq!(code_of(created), "no_workspace");
    }

    #[test]
    fn summary_starts_empty_for_every_asset_kind() {
        let (host, _) = workspace_host();

        let summary = summary_of(&host);

        for kind in ["image", "sound", "video", "prompt", "voice"] {
            assert_eq!(summary["assets"][kind], 0);
            assert_eq!(summary["unfiled"][kind], 0);
        }
    }
}

mod library_tag {
    use super::*;

    #[test]
    fn normalizes_and_deduplicates_tags_on_assets() {
        let (host, _) = workspace_host();

        let prompt = create_prompt(&host, "Intro", &["Sci Fi", "sci-fi", "#Mood", "  "]);

        assert_eq!(tags_of(&prompt), ["mood", "sci-fi"]);
    }

    #[test]
    fn rejects_an_asset_with_more_tags_than_the_limit() {
        let (host, _) = workspace_host();

        let result = prompt_with_tags(&host, "Intro", &numbered_tags(TAG_LIMIT + 1));

        assert_eq!(code_of(result), "tag_limit");
        assert_eq!(listed_count(&host, "library_prompt_list"), 0);
    }

    #[test]
    fn lists_tags_with_counts_per_asset_kind() {
        let (host, _) = workspace_host();
        create_prompt(&host, "One", &["shared", "solo"]);
        create_prompt(&host, "Two", &["shared"]);
        upload_image(&host, "cover.png", upload_input(None, &["shared"])).unwrap();

        let shared = tag_entry(&host, "shared");
        let solo = tag_entry(&host, "solo");

        assert_eq!(count_of(&shared, "prompt"), 2);
        assert_eq!(count_of(&shared, "image"), 1);
        assert_eq!(count_of(&solo, "prompt"), 1);
        assert_eq!(count_of(&solo, "image"), 0);
    }

    #[test]
    fn renames_a_tag_across_kinds_and_normalizes_it() {
        let (host, _) = workspace_host();
        create_prompt(&host, "Intro", &["old"]);
        upload_image(&host, "cover.png", upload_input(None, &["old"])).unwrap();

        let renamed = host
            .invoke(
                "library_tag_rename",
                json!({ "from": "old", "to": "New Name" }),
            )
            .unwrap();

        assert_eq!(renamed["tag"], "new-name");
        assert_eq!(count_of(&renamed, "prompt"), 1);
        assert_eq!(count_of(&renamed, "image"), 1);
        assert!(tag_entry(&host, "old").is_null());
        assert_eq!(
            tags_of(&list_of(&host, "library_prompt_list")[0]),
            ["new-name"]
        );
    }

    #[test]
    fn rejects_renaming_to_an_invalid_tag() {
        let (host, _) = workspace_host();
        create_prompt(&host, "Intro", &["one", "two"]);

        let existing = host.invoke("library_tag_rename", json!({ "from": "one", "to": "two" }));
        let blank = host.invoke("library_tag_rename", json!({ "from": "one", "to": "  " }));
        let unknown = host.invoke(
            "library_tag_rename",
            json!({ "from": "ghost", "to": "new" }),
        );

        assert_eq!(code_of(existing), "tag_exists");
        assert_eq!(code_of(blank), "invalid_tag");
        assert_eq!(code_of(unknown), "tag_not_found");
        assert_eq!(
            tags_of(&list_of(&host, "library_prompt_list")[0]),
            ["one", "two"]
        );
    }

    #[test]
    fn merges_a_tag_into_another_without_duplicating_it() {
        let (host, _) = workspace_host();
        create_prompt(&host, "Only source", &["source"]);
        create_prompt(&host, "Only target", &["target"]);
        create_prompt(&host, "Both", &["source", "target"]);

        let merged = host
            .invoke(
                "library_tag_merge",
                json!({ "from": "source", "into": "target" }),
            )
            .unwrap();

        assert_eq!(merged["tag"], "target");
        assert_eq!(count_of(&merged, "prompt"), 3);
        assert!(tag_entry(&host, "source").is_null());
        for prompt in list_of(&host, "library_prompt_list").as_array().unwrap() {
            assert_eq!(tags_of(prompt), ["target"]);
        }
    }

    #[test]
    fn rejects_merging_unknown_or_blank_tags() {
        let (host, _) = workspace_host();
        create_prompt(&host, "Intro", &["real"]);

        let unknown_source = host.invoke(
            "library_tag_merge",
            json!({ "from": "ghost", "into": "real" }),
        );
        let unknown_target = host.invoke(
            "library_tag_merge",
            json!({ "from": "real", "into": "ghost" }),
        );
        let blank_target = host.invoke("library_tag_merge", json!({ "from": "real", "into": " " }));

        assert_eq!(code_of(unknown_source), "tag_not_found");
        assert_eq!(code_of(unknown_target), "tag_not_found");
        assert_eq!(code_of(blank_target), "invalid_tag");
    }

    #[test]
    fn merging_never_pushes_an_asset_past_the_tag_limit() {
        let (host, _) = workspace_host();
        let mut full = numbered_tags(TAG_LIMIT - 1);
        full.push("source".to_string());
        prompt_with_tags(&host, "Full", &full).unwrap();
        create_prompt(&host, "Target holder", &["target"]);

        host.invoke(
            "library_tag_merge",
            json!({ "from": "source", "into": "target" }),
        )
        .unwrap();

        let prompts = list_of(&host, "library_prompt_list");
        let full_prompt = prompts
            .as_array()
            .unwrap()
            .iter()
            .find(|prompt| prompt["name"] == "Full")
            .unwrap();
        assert!(tags_of(full_prompt).len() <= TAG_LIMIT);
        assert!(!tags_of(full_prompt).contains(&"source".to_string()));
    }

    #[test]
    fn deletes_a_tag_from_assets_but_keeps_the_assets() {
        let (host, _) = workspace_host();
        create_prompt(&host, "One", &["gone", "kept"]);
        create_prompt(&host, "Two", &["gone"]);

        let removed = host
            .invoke("library_tag_delete", json!({ "tag": "gone" }))
            .unwrap();

        assert_eq!(removed, 2);
        assert!(tag_entry(&host, "gone").is_null());
        let prompts = list_of(&host, "library_prompt_list");
        assert_eq!(prompts.as_array().unwrap().len(), 2);
        assert!(tags_of(&prompts[0]).is_empty());
        assert_eq!(tags_of(&prompts[1]), ["kept"]);
    }

    #[test]
    fn rejects_deleting_an_unknown_tag() {
        let (host, _) = workspace_host();

        let result = host.invoke("library_tag_delete", json!({ "tag": "ghost" }));

        assert_eq!(code_of(result), "tag_not_found");
    }
}

mod library_voice {
    use super::*;

    #[test]
    fn creates_a_preset_voice_with_sample_text() {
        let (host, _) = workspace_host();

        let created = host
            .invoke(
                "library_voice_create",
                json!({ "input": preset_voice_input("  Narrator ") }),
            )
            .unwrap();

        assert_eq!(created["name"], "Narrator");
        assert_eq!(created["engine"], "local-engine");
        assert_eq!(created["engineKind"], "local");
        assert_eq!(created["source"], "preset");
        assert_eq!(created["preset"], "narrator");
        assert_eq!(
            created["sampleText"],
            "Hello, this is a sample voice for your story."
        );
        assert_eq!(created["rights"], "own");
        assert!(created["collectionId"].is_null());
        assert!(tags_of(&created).is_empty());
    }

    #[test]
    fn picks_the_sample_text_of_the_voice_language() {
        let (host, _) = workspace_host();

        let created = voice_with(&host, json!({ "language": "vi" })).unwrap();

        assert!(
            created["sampleText"]
                .as_str()
                .unwrap()
                .starts_with("Xin chào")
        );
    }

    #[test]
    fn rejects_incomplete_voice_definitions() {
        let (host, _) = workspace_host();

        let blank_name = voice_with(&host, json!({ "name": "  " }));
        let blank_engine = voice_with(&host, json!({ "engine": " " }));
        let missing_preset = voice_with(&host, json!({ "preset": " " }));
        let clone_without_reference =
            voice_with(&host, json!({ "source": "clone", "preset": null }));
        let clone_on_preset_only_engine = voice_with(
            &host,
            json!({ "source": "clone", "engine": "edge-read-aloud", "reference": { "kind": "sound", "soundId": 1 } }),
        );

        assert_eq!(code_of(blank_name), "voice_invalid");
        assert_eq!(code_of(blank_engine), "voice_invalid");
        assert_eq!(code_of(missing_preset), "voice_invalid");
        assert_eq!(code_of(clone_without_reference), "voice_reference_invalid");
        assert_eq!(code_of(clone_on_preset_only_engine), "voice_invalid");
        assert_eq!(listed_count(&host, "library_voice_list"), 0);
    }

    #[test]
    fn rejects_clone_recording_over_thirty_seconds() {
        let (host, _) = workspace_host();

        let result = voice_with(
            &host,
            json!({
                "source": "clone",
                "preset": null,
                "reference": { "kind": "recording", "data": "AAAA", "mime": "audio/webm", "durationMs": RECORDING_TOO_LONG_MS },
            }),
        );

        assert_eq!(code_of(result), "voice_reference_invalid");
        assert_eq!(listed_count(&host, "library_voice_list"), 0);
    }

    #[test]
    fn updates_every_editable_voice_field() {
        let (host, _) = workspace_host();
        let collection = collection_id_of(&create_collection(&host, "Cast"));
        let id = id_of(&create_voice(&host, "Narrator"));

        let updated = host
            .invoke(
                "library_voice_update",
                json!({
                    "id": id,
                    "patch": {
                        "name": " Hero ",
                        "sampleText": "  spaced    out   words ",
                        "rights": "licensed",
                        "collectionId": collection,
                        "tags": ["Warm"],
                    },
                }),
            )
            .unwrap();

        assert_eq!(updated["name"], "Hero");
        assert_eq!(updated["sampleText"], "spaced out words");
        assert_eq!(updated["rights"], "licensed");
        assert_eq!(updated["collectionId"], collection);
        assert_eq!(tags_of(&updated), ["warm"]);
    }

    #[test]
    fn rejects_a_blank_sample_text_and_a_missing_voice() {
        let (host, _) = workspace_host();
        let id = id_of(&create_voice(&host, "Narrator"));

        let blank = host.invoke(
            "library_voice_update",
            json!({ "id": id, "patch": { "sampleText": "  " } }),
        );
        let missing = host.invoke(
            "library_voice_update",
            json!({ "id": 999, "patch": { "name": "Ghost" } }),
        );

        assert_eq!(code_of(blank), "voice_invalid");
        assert_eq!(code_of(missing), "voice_not_found");
    }

    #[test]
    fn deletes_voices_with_tags_ignoring_unknown_ids() {
        let (host, _) = workspace_host();
        let id = id_of(&create_voice(&host, "Narrator"));
        host.invoke(
            "library_voice_update",
            json!({ "id": id, "patch": { "tags": ["solo"] } }),
        )
        .unwrap();

        let deleted = host
            .invoke("library_voice_delete", json!({ "ids": [id, 999] }))
            .unwrap();

        assert_eq!(deleted, 1);
        assert_eq!(listed_count(&host, "library_voice_list"), 0);
        assert!(tag_entry(&host, "solo").is_null());
    }
}
