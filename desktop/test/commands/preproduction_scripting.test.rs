use crate::features::preproduction::scripting::candidates::Candidate;
use crate::features::preproduction::scripting::commit::ChapterCommit;
use crate::features::preproduction::scripting::commit::ChapterDraft;
use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::preproduction::scripting::review::ReviewBasis;
use crate::features::preproduction::scripting::review::validate_blocks;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use crate::testing::host::CommandHost;
use crate::testing::novels::code_of;
use crate::testing::novels::workspace_host;
use crate::testing::projects::tick;
use crate::testing::scripting::audiobook_script;
use crate::testing::scripting::block_json;
use crate::testing::scripting::block_of;
use crate::testing::scripting::cast_names;
use crate::testing::scripting::chapter_unit;
use crate::testing::scripting::create_script;
use crate::testing::scripting::film_script;
use crate::testing::scripting::free_unit;
use crate::testing::scripting::get_script;
use crate::testing::scripting::ids_of_blocks;
use crate::testing::scripting::module_state;
use crate::testing::scripting::project_with_chapters;
use crate::testing::scripting::read_script_file;
use crate::testing::scripting::read_unit_file;
use crate::testing::scripting::scripted_project;
use crate::testing::scripting::scripting_dir;
use crate::testing::scripting::scripting_of;
use crate::testing::scripting::unit_of;
use crate::testing::scripting::unit_path;
use serde_json::Value;
use serde_json::json;
use std::collections::BTreeMap;

const OLD_STAMP: &str = "2026-01-01T00:00:00.000Z";
const NEW_STAMP: &str = "2026-03-01T00:00:00.000Z";
const DISK_STAMP: &str = "2026-02-01T00:00:00.000Z";

fn cast_add(host: &CommandHost, project_id: i64, name: &str) -> Result<Value, Value> {
    host.invoke(
        "preproduction_scripting_cast_add",
        json!({ "projectId": project_id, "name": name }),
    )
}

fn cast_remove(host: &CommandHost, project_id: i64, id: &str) -> Value {
    host.invoke(
        "preproduction_scripting_cast_remove",
        json!({ "projectId": project_id, "id": id }),
    )
    .unwrap()
}

fn cast_rename(host: &CommandHost, project_id: i64, id: &str, name: &str) -> Result<Value, Value> {
    host.invoke(
        "preproduction_scripting_cast_rename",
        json!({ "projectId": project_id, "id": id, "name": name }),
    )
}

fn chapter_project(host: &CommandHost) -> (i64, String) {
    let (project_id, chapters) = project_with_chapters(host, &["One"]);
    create_script(host, project_id, audiobook_script(Vec::new()));
    (project_id, chapters[0].clone())
}

fn commit_of(
    host: &CommandHost,
    project_id: i64,
    unit_id: &str,
    draft: ChapterDraft,
) -> ChapterCommit {
    scripting_of(host)
        .chapter_commit(project_id, unit_id, draft)
        .unwrap()
}

fn draft_of(blocks: Vec<ScriptBlock>) -> ChapterDraft {
    ChapterDraft {
        blocks,
        ..ChapterDraft::default()
    }
}

fn error_code<T: std::fmt::Debug>(result: AppResult<T>) -> String {
    let error: AppError = result.unwrap_err();
    code_of(Err::<Value, Value>(serde_json::to_value(error).unwrap()))
}

fn film_project(host: &CommandHost) -> i64 {
    let project_id = scripted_project(host);
    let unit = free_unit("u1", "Opening", Value::Null, "");
    create_script(host, project_id, film_script(vec![unit]));
    project_id
}

fn import_candidates(host: &CommandHost, project_id: i64, candidates: Value) -> Value {
    host.invoke(
        "preproduction_scripting_cast_import",
        json!({ "projectId": project_id, "candidates": candidates }),
    )
    .unwrap()
}

fn save_script(host: &CommandHost, project_id: i64, script: Value) -> Result<Value, Value> {
    host.invoke(
        "preproduction_scripting_save",
        json!({ "projectId": project_id, "script": script }),
    )
}

fn save_unit(host: &CommandHost, project_id: i64, unit: Value) -> Result<Value, Value> {
    host.invoke(
        "preproduction_scripting_unit_save",
        json!({ "projectId": project_id, "unit": unit }),
    )
}

fn script_with_seq(mut script: Value, seq: i64) -> Value {
    script["seq"] = json!(seq);
    script
}

fn text_unit(id: &str, text: &str, updated: &str) -> Value {
    free_unit(
        id,
        id,
        json!([block_json("", "narration", text, "")]),
        updated,
    )
}

fn whos_of(commit: &ChapterCommit) -> Vec<String> {
    commit
        .unit
        .blocks
        .iter()
        .flatten()
        .map(|block| block.who.clone())
        .collect()
}

mod scripting_script {
    use super::*;

    #[test]
    fn stores_the_script_with_each_unit_in_a_file() {
        let (host, folder) = workspace_host();
        let project_id = scripted_project(&host);
        let mut script = film_script(vec![
            free_unit(
                "u1",
                "Opening",
                json!([block_json("B1", "narration", "Dawn", "")]),
                "",
            ),
            free_unit("u2", "Closing", Value::Null, ""),
        ]);
        script["cast"] = json!([{ "id": "ghost", "name": "Ghost", "kind": "extra", "c": 0 }]);

        let created = create_script(&host, project_id, script);

        assert_eq!(created["units"].as_array().unwrap().len(), 2);
        assert_eq!(created["cast"], json!([]));
        let stored = read_script_file(&folder, project_id);
        assert_eq!(stored["units"][0]["title"], "Opening");
        assert!(stored["units"][0].get("blocks").is_none());
        let body = read_unit_file(&folder, project_id, "u1").unwrap();
        assert_eq!(body["blocks"][0]["text"], "Dawn");
        assert!(read_unit_file(&folder, project_id, "u2").is_some());
    }

    #[test]
    fn keeps_the_first_script_when_created_again() {
        let (host, _) = workspace_host();
        let project_id = scripted_project(&host);
        create_script(
            &host,
            project_id,
            film_script(vec![free_unit("u1", "First", Value::Null, "")]),
        );

        let again = create_script(
            &host,
            project_id,
            film_script(vec![
                free_unit("u1", "Second", Value::Null, ""),
                free_unit("u2", "Other", Value::Null, ""),
            ]),
        );

        assert_eq!(again["units"].as_array().unwrap().len(), 1);
        assert_eq!(again["units"][0]["title"], "First");
    }

    #[test]
    fn rejects_duplicate_and_malformed_unit_ids() {
        let (host, _) = workspace_host();
        let project_id = scripted_project(&host);
        let duplicated = film_script(vec![
            free_unit("u1", "A", Value::Null, ""),
            free_unit("u1", "B", Value::Null, ""),
        ]);
        let malformed = film_script(vec![free_unit("../evil", "A", Value::Null, "")]);

        for script in [duplicated, malformed] {
            let result = host.invoke(
                "preproduction_scripting_create",
                json!({ "projectId": project_id, "script": script }),
            );

            assert_eq!(code_of(result), "invalid_input");
        }
        assert_eq!(get_script(&host, project_id), Value::Null);
    }

    #[test]
    fn skips_chapter_units_that_have_no_blocks() {
        let (host, folder) = workspace_host();
        let project_id = scripted_project(&host);
        let units = vec![
            chapter_unit("c1", Value::Null),
            chapter_unit("c2", json!([block_json("B1", "narration", "Hi", "")])),
        ];

        let created = create_script(&host, project_id, audiobook_script(units));

        assert_eq!(created["units"].as_array().unwrap().len(), 1);
        assert_eq!(created["units"][0]["id"], "c2");
        assert!(read_unit_file(&folder, project_id, "c1").is_none());
    }

    #[test]
    fn reads_nothing_until_a_script_exists() {
        let (host, _) = workspace_host();
        let project_id = scripted_project(&host);

        assert_eq!(get_script(&host, project_id), Value::Null);

        create_script(
            &host,
            project_id,
            film_script(vec![text_unit("u1", "Hi", "")]),
        );
        let script = get_script(&host, project_id);

        assert_eq!(unit_of(&script, "u1")["blocks"][0]["text"], "Hi");
    }

    #[test]
    fn deletes_the_whole_scripting_folder() {
        let (host, folder) = workspace_host();
        let project_id = scripted_project(&host);
        create_script(
            &host,
            project_id,
            film_script(vec![text_unit("u1", "Hi", "")]),
        );
        assert!(scripting_dir(&folder, project_id).exists());

        let result = host.invoke(
            "preproduction_scripting_delete",
            json!({ "projectId": project_id }),
        );

        assert_eq!(result.unwrap(), Value::Null);
        assert!(!scripting_dir(&folder, project_id).exists());
        assert_eq!(get_script(&host, project_id), Value::Null);
    }

    #[test]
    fn fails_for_a_project_that_does_not_exist() {
        let (host, _) = workspace_host();

        let got = host.invoke("preproduction_scripting_get", json!({ "projectId": 999 }));
        let deleted = host.invoke(
            "preproduction_scripting_delete",
            json!({ "projectId": 999 }),
        );
        let created = host.invoke(
            "preproduction_scripting_create",
            json!({ "projectId": 999, "script": film_script(Vec::new()) }),
        );

        assert_eq!(code_of(got), "not_found");
        assert_eq!(code_of(deleted), "not_found");
        assert_eq!(code_of(created), "not_found");
    }

    #[test]
    fn fails_without_an_open_workspace() {
        let host = CommandHost::new(Vec::new());
        host.manage_novel_services();

        let got = host.invoke("preproduction_scripting_get", json!({ "projectId": 1 }));
        let added = cast_add(&host, 1, "Mira");

        assert_eq!(code_of(got), "no_workspace");
        assert_eq!(code_of(added), "no_workspace");
    }
}

mod scripting_save {
    use super::*;

    #[test]
    fn needs_a_script_that_already_exists() {
        let (host, _) = workspace_host();
        let project_id = scripted_project(&host);

        let result = save_script(&host, project_id, film_script(Vec::new()));

        assert_eq!(code_of(result), "not_found");
    }

    #[test]
    fn keeps_the_stored_seq_and_cast() {
        let (host, folder) = workspace_host();
        let project_id = scripted_project(&host);
        create_script(
            &host,
            project_id,
            script_with_seq(film_script(Vec::new()), 5),
        );
        cast_add(&host, project_id, "Mira").unwrap();
        let mut script = script_with_seq(film_script(Vec::new()), 99);
        script["useq"] = json!(7);

        save_script(&host, project_id, script).unwrap();

        let stored = read_script_file(&folder, project_id);
        assert_eq!(stored["seq"], 5);
        assert_eq!(stored["useq"], 7);
        assert_eq!(cast_names(&stored["cast"]), vec!["Mira"]);
    }

    #[test]
    fn removes_the_files_of_units_that_were_dropped() {
        let (host, folder) = workspace_host();
        let project_id = scripted_project(&host);
        let both = vec![text_unit("u1", "A", ""), text_unit("u2", "B", "")];
        create_script(&host, project_id, film_script(both));

        save_script(
            &host,
            project_id,
            film_script(vec![text_unit("u1", "A", "")]),
        )
        .unwrap();

        let stored = read_script_file(&folder, project_id);
        assert_eq!(stored["units"].as_array().unwrap().len(), 1);
        assert!(read_unit_file(&folder, project_id, "u1").is_some());
        assert!(!unit_path(&folder, project_id, "u2").exists());
    }

    #[test]
    fn keeps_the_unit_on_disk_when_it_is_newer() {
        let (host, _) = workspace_host();
        let project_id = scripted_project(&host);
        let disk = free_unit(
            "u1",
            "Disk",
            json!([block_json("B1", "narration", "disk", "")]),
            DISK_STAMP,
        );
        create_script(&host, project_id, film_script(vec![disk]));
        let stale = free_unit(
            "u1",
            "Stale",
            json!([block_json("B1", "narration", "stale", "")]),
            OLD_STAMP,
        );

        save_script(&host, project_id, film_script(vec![stale])).unwrap();

        let unit = unit_of(&get_script(&host, project_id), "u1");
        assert_eq!(unit["title"], "Disk");
        assert_eq!(unit["blocks"][0]["text"], "disk");
    }

    #[test]
    fn takes_the_incoming_unit_when_it_is_newer() {
        let (host, _) = workspace_host();
        let project_id = scripted_project(&host);
        let disk = free_unit(
            "u1",
            "Disk",
            json!([block_json("B1", "narration", "disk", "")]),
            DISK_STAMP,
        );
        create_script(&host, project_id, film_script(vec![disk]));
        let fresh = free_unit(
            "u1",
            "Fresh",
            json!([block_json("B1", "narration", "fresh", "")]),
            NEW_STAMP,
        );

        save_script(&host, project_id, film_script(vec![fresh])).unwrap();

        let unit = unit_of(&get_script(&host, project_id), "u1");
        assert_eq!(unit["title"], "Fresh");
        assert_eq!(unit["blocks"][0]["text"], "fresh");
    }

    #[test]
    fn keeps_chapter_units_the_editor_did_not_send() {
        let (host, folder) = workspace_host();
        let project_id = scripted_project(&host);
        let blocks = json!([block_json("B1", "narration", "Hi", "")]);
        let both = vec![
            chapter_unit("c1", blocks.clone()),
            chapter_unit("c2", blocks.clone()),
        ];
        create_script(&host, project_id, audiobook_script(both));

        save_script(
            &host,
            project_id,
            audiobook_script(vec![chapter_unit("c1", blocks)]),
        )
        .unwrap();

        let script = get_script(&host, project_id);
        assert_eq!(script["units"].as_array().unwrap().len(), 2);
        assert!(read_unit_file(&folder, project_id, "c2").is_some());
    }

    #[test]
    fn drops_chapter_units_once_the_preset_changes() {
        let (host, folder) = workspace_host();
        let project_id = scripted_project(&host);
        let blocks = json!([block_json("B1", "narration", "Hi", "")]);
        create_script(
            &host,
            project_id,
            audiobook_script(vec![
                chapter_unit("c1", blocks.clone()),
                chapter_unit("c2", blocks),
            ]),
        );

        save_script(
            &host,
            project_id,
            film_script(vec![text_unit("u1", "A", "")]),
        )
        .unwrap();

        let script = get_script(&host, project_id);
        assert_eq!(script["units"].as_array().unwrap().len(), 1);
        assert_eq!(script["units"][0]["id"], "u1");
        assert!(!unit_path(&folder, project_id, "c1").exists());
        assert!(!unit_path(&folder, project_id, "c2").exists());
    }

    #[test]
    fn refuses_duplicate_ids_and_keeps_the_script() {
        let (host, _) = workspace_host();
        let project_id = scripted_project(&host);
        create_script(
            &host,
            project_id,
            film_script(vec![text_unit("u1", "A", "")]),
        );
        let duplicated = film_script(vec![text_unit("u2", "B", ""), text_unit("u2", "C", "")]);

        let result = save_script(&host, project_id, duplicated);

        assert_eq!(code_of(result), "invalid_input");
        let script = get_script(&host, project_id);
        assert_eq!(script["units"].as_array().unwrap().len(), 1);
        assert_eq!(script["units"][0]["id"], "u1");
    }
}

mod scripting_unit {
    use super::*;

    fn first_save(host: &CommandHost, project_id: i64) -> Value {
        let blocks = json!([
            block_json("", "narration", "a", ""),
            block_json("tmp", "dialogue", "b", ""),
        ]);
        save_unit(host, project_id, free_unit("u1", "Opening", blocks, "")).unwrap()
    }

    #[test]
    fn numbers_new_blocks_in_sequence() {
        let (host, folder) = workspace_host();
        let project_id = film_project(&host);

        let saved = first_save(&host, project_id);

        assert_eq!(ids_of_blocks(&saved), vec!["B1", "B2"]);
        assert_ne!(saved["updated"], "");
        assert_eq!(read_script_file(&folder, project_id)["seq"], 2);
        let body = read_unit_file(&folder, project_id, "u1").unwrap();
        assert_eq!(body["updated"], saved["updated"]);
    }

    #[test]
    fn keeps_known_ids_and_numbers_only_new_blocks() {
        let (host, _) = workspace_host();
        let project_id = film_project(&host);
        let mut next = first_save(&host, project_id);
        next["blocks"]
            .as_array_mut()
            .unwrap()
            .push(block_json("", "action", "c", ""));

        let saved = save_unit(&host, project_id, next).unwrap();

        assert_eq!(ids_of_blocks(&saved), vec!["B1", "B2", "B3"]);
    }

    #[test]
    fn rejects_a_unit_that_changed_since_it_was_read() {
        let (host, _) = workspace_host();
        let project_id = film_project(&host);
        let read = first_save(&host, project_id);
        tick();
        save_unit(&host, project_id, read.clone()).unwrap();

        let result = save_unit(&host, project_id, read);

        let error = result.unwrap_err();
        assert_eq!(error["code"], "invalid_input");
        assert!(
            error["detail"]
                .as_str()
                .unwrap()
                .contains("changed since it was read")
        );
    }

    #[test]
    fn adds_a_unit_the_script_does_not_list_yet() {
        let (host, folder) = workspace_host();
        let project_id = film_project(&host);

        save_unit(&host, project_id, text_unit("u9", "Brand new", "")).unwrap();

        let script = get_script(&host, project_id);
        assert_eq!(script["units"].as_array().unwrap().len(), 2);
        assert_eq!(ids_of_blocks(&unit_of(&script, "u9")), vec!["B1"]);
        assert!(read_unit_file(&folder, project_id, "u9").is_some());
    }

    #[test]
    fn rejects_a_chapter_id_that_is_not_the_unit_id() {
        let (host, _) = workspace_host();
        let project_id = film_project(&host);
        let unit = json!({ "id": "u1", "chapterId": "c2", "blocks": [] });

        let result = save_unit(&host, project_id, unit);

        assert_eq!(code_of(result), "invalid_input");
    }

    #[test]
    fn rejects_a_malformed_unit_id() {
        let (host, _) = workspace_host();
        let project_id = film_project(&host);

        let result = save_unit(&host, project_id, text_unit("bad id", "x", ""));

        assert_eq!(code_of(result), "invalid_input");
    }

    #[test]
    fn needs_a_script_that_already_exists() {
        let (host, _) = workspace_host();
        let project_id = scripted_project(&host);

        let result = save_unit(&host, project_id, text_unit("u1", "x", ""));

        assert_eq!(code_of(result), "not_found");
    }

    #[test]
    fn discards_a_chapter_unit_saved_without_blocks() {
        let (host, folder) = workspace_host();
        let project_id = scripted_project(&host);
        let blocks = json!([block_json("B1", "narration", "Hi", "")]);
        let units = vec![
            chapter_unit("c1", blocks.clone()),
            chapter_unit("c2", blocks),
        ];
        create_script(&host, project_id, audiobook_script(units));

        save_unit(&host, project_id, chapter_unit("c1", Value::Null)).unwrap();

        let script = get_script(&host, project_id);
        assert_eq!(script["units"].as_array().unwrap().len(), 1);
        assert_eq!(script["units"][0]["id"], "c2");
        assert!(!unit_path(&folder, project_id, "c1").exists());
    }

    #[test]
    fn keeps_a_free_unit_saved_without_blocks() {
        let (host, folder) = workspace_host();
        let project_id = film_project(&host);

        save_unit(
            &host,
            project_id,
            free_unit("u1", "Renamed", Value::Null, ""),
        )
        .unwrap();

        let script = get_script(&host, project_id);
        assert_eq!(unit_of(&script, "u1")["blocks"], Value::Null);
        assert!(read_unit_file(&folder, project_id, "u1").is_some());
    }
}

mod scripting_cast {
    use super::*;

    #[test]
    fn needs_a_script_that_already_exists() {
        let (host, _) = workspace_host();
        let project_id = scripted_project(&host);

        let result = cast_add(&host, project_id, "Mira");

        assert_eq!(code_of(result), "not_found");
    }

    #[test]
    fn adds_trimmed_members_with_rising_colors() {
        let (host, folder) = workspace_host();
        let project_id = film_project(&host);

        cast_add(&host, project_id, "  Mira ").unwrap();
        let cast = cast_add(&host, project_id, "Tom").unwrap();

        assert_eq!(cast_names(&cast), vec!["Mira", "Tom"]);
        assert_eq!(cast[0]["kind"], "extra");
        assert_eq!(
            [cast[0]["c"].as_i64(), cast[1]["c"].as_i64()],
            [Some(0), Some(1)]
        );
        assert!(cast[0]["id"].as_str().unwrap().starts_with("spk"));
        assert_ne!(cast[0]["id"], cast[1]["id"]);
        assert_eq!(read_script_file(&folder, project_id)["cast"], cast);
    }

    #[test]
    fn ignores_a_name_already_in_the_cast() {
        let (host, _) = workspace_host();
        let project_id = film_project(&host);
        cast_add(&host, project_id, "Mira").unwrap();

        let cast = cast_add(&host, project_id, "  MIRA ").unwrap();

        assert_eq!(cast_names(&cast), vec!["Mira"]);
    }

    #[test]
    fn rejects_an_empty_name_on_add_and_rename() {
        let (host, _) = workspace_host();
        let project_id = film_project(&host);
        let cast = cast_add(&host, project_id, "Mira").unwrap();
        let id = cast[0]["id"].as_str().unwrap();

        let added = cast_add(&host, project_id, "   ");
        let renamed = cast_rename(&host, project_id, id, "  ");

        assert_eq!(code_of(added), "invalid_input");
        assert_eq!(code_of(renamed), "invalid_input");
    }

    #[test]
    fn renames_a_member_and_ignores_clashes() {
        let (host, _) = workspace_host();
        let project_id = film_project(&host);
        cast_add(&host, project_id, "Mira").unwrap();
        let cast = cast_add(&host, project_id, "Tom").unwrap();
        let mira = cast[0]["id"].as_str().unwrap();
        let tom = cast[1]["id"].as_str().unwrap();

        let renamed = cast_rename(&host, project_id, mira, " Mirabel ").unwrap();
        let clashed = cast_rename(&host, project_id, tom, "mirabel").unwrap();
        let unknown = cast_rename(&host, project_id, "ghost", "Nobody").unwrap();

        assert_eq!(cast_names(&renamed), vec!["Mirabel", "Tom"]);
        assert_eq!(cast_names(&clashed), vec!["Mirabel", "Tom"]);
        assert_eq!(cast_names(&unknown), vec!["Mirabel", "Tom"]);
    }

    #[test]
    fn keeps_a_member_who_still_has_lines() {
        let (host, _) = workspace_host();
        let project_id = film_project(&host);
        let cast = cast_add(&host, project_id, "Mira").unwrap();
        let mira = cast[0]["id"].as_str().unwrap().to_string();
        let blocks = json!([block_json("", "dialogue", "Hello", &mira)]);
        save_unit(&host, project_id, free_unit("u1", "Opening", blocks, "")).unwrap();
        let tom = cast_add(&host, project_id, "Tom").unwrap()[1]["id"]
            .as_str()
            .unwrap()
            .to_string();

        let after_tom = cast_remove(&host, project_id, &tom);
        let after_mira = cast_remove(&host, project_id, &mira);

        assert_eq!(cast_names(&after_tom), vec!["Mira"]);
        assert_eq!(cast_names(&after_mira), vec!["Mira"]);
    }

    #[test]
    fn imports_only_candidates_that_are_not_taken() {
        let (host, _) = workspace_host();
        let project_id = film_project(&host);
        let candidates = json!([
            { "id": "kb1", "name": " Lan " },
            { "id": "kb1", "name": "Same id" },
            { "id": "kb2", "name": "lan" },
            { "id": "kb3", "name": "  " },
            { "id": "kb4", "name": "Bao" },
        ]);

        let cast = import_candidates(&host, project_id, candidates);

        assert_eq!(cast_names(&cast), vec!["Lan", "Bao"]);
        assert_eq!(cast[0]["kind"], "kb");
        assert_eq!(
            [cast[0]["c"].as_i64(), cast[1]["c"].as_i64()],
            [Some(0), Some(1)]
        );
    }
}

mod scripting_modules {
    use super::*;

    #[test]
    fn reports_idle_chapters_before_any_script() {
        let (host, _) = workspace_host();
        let (project_id, _) = project_with_chapters(&host, &["One", "Two"]);

        let state = module_state(&host, project_id, "scripting");

        assert_eq!(state["state"], "idle");
        assert_eq!(
            [state["done"].as_u64(), state["total"].as_u64()],
            [Some(0), Some(2)]
        );
    }

    #[test]
    fn follows_the_chapters_written_into_the_script() {
        let (host, _) = workspace_host();
        let (project_id, chapters) = project_with_chapters(&host, &["One", "Two"]);
        let blocks = json!([block_json("", "narration", "Hi", "")]);
        let first = chapter_unit(&chapters[0], blocks.clone());
        create_script(&host, project_id, audiobook_script(vec![first]));

        let doing = module_state(&host, project_id, "scripting");
        save_unit(&host, project_id, chapter_unit(&chapters[1], blocks)).unwrap();
        let done = module_state(&host, project_id, "scripting");

        assert_eq!(doing["state"], "doing");
        assert_eq!(doing["note"], "1/2 chapters");
        assert_eq!(done["state"], "done");
        assert_eq!(done["note"], "2/2 chapters");
    }

    #[test]
    fn goes_back_to_idle_when_the_script_is_deleted() {
        let (host, _) = workspace_host();
        let (project_id, chapters) = project_with_chapters(&host, &["One"]);
        let blocks = json!([block_json("", "narration", "Hi", "")]);
        let unit = chapter_unit(&chapters[0], blocks);
        create_script(&host, project_id, audiobook_script(vec![unit]));
        assert_eq!(
            module_state(&host, project_id, "scripting")["state"],
            "done"
        );

        host.invoke(
            "preproduction_scripting_delete",
            json!({ "projectId": project_id }),
        )
        .unwrap();

        assert_eq!(
            module_state(&host, project_id, "scripting")["state"],
            "idle"
        );
    }
}

mod scripting_apply {
    use super::*;

    #[test]
    fn replaces_the_blocks_and_numbers_the_new_ones() {
        let (host, folder) = workspace_host();
        let project_id = scripted_project(&host);
        let unit = free_unit(
            "u1",
            "Opening",
            json!([block_json("B1", "narration", "old", "")]),
            "",
        );
        create_script(
            &host,
            project_id,
            script_with_seq(film_script(vec![unit]), 1),
        );
        let blocks = vec![
            block_of("B1", "narration", "edited", ""),
            block_of("", "action", "new", ""),
        ];

        let applied = scripting_of(&host)
            .unit_apply(project_id, "u1", blocks)
            .unwrap();

        let ids: Vec<&str> = applied
            .blocks
            .iter()
            .flatten()
            .map(|block| block.id.as_str())
            .collect();
        assert_eq!(ids, vec!["B1", "B2"]);
        assert!(!applied.updated.is_empty());
        let body = read_unit_file(&folder, project_id, "u1").unwrap();
        assert_eq!(body["blocks"][0]["text"], "edited");
        assert_eq!(body["blocks"][1]["text"], "new");
    }

    #[test]
    fn creates_the_unit_of_a_chapter_without_one() {
        let (host, folder) = workspace_host();
        let (project_id, chapter_id) = chapter_project(&host);

        let applied = scripting_of(&host)
            .unit_apply(
                project_id,
                &chapter_id,
                vec![block_of("", "narration", "Hi", "")],
            )
            .unwrap();

        assert_eq!(applied.chapter_id.as_deref(), Some(chapter_id.as_str()));
        let stored = read_script_file(&folder, project_id);
        assert_eq!(stored["units"][0]["chapterId"], chapter_id);
        assert_eq!(
            read_unit_file(&folder, project_id, &chapter_id).unwrap()["blocks"][0]["id"],
            "B1"
        );
    }

    #[test]
    fn refuses_a_unit_that_is_not_in_the_project() {
        let (host, _) = workspace_host();
        let project_id = film_project(&host);

        let result = scripting_of(&host).unit_apply(project_id, "ghost", Vec::new());

        assert_eq!(error_code(result), "not_found");
    }

    #[test]
    fn refuses_a_chapter_when_the_script_has_free_units() {
        let (host, _) = workspace_host();
        let (project_id, chapters) = project_with_chapters(&host, &["One"]);
        create_script(&host, project_id, film_script(Vec::new()));

        let result = scripting_of(&host).unit_apply(project_id, &chapters[0], Vec::new());

        assert_eq!(error_code(result), "not_found");
    }

    #[test]
    fn refuses_a_malformed_unit_id() {
        let (host, _) = workspace_host();
        let project_id = film_project(&host);

        let result = scripting_of(&host).unit_apply(project_id, "../x", Vec::new());

        assert_eq!(error_code(result), "invalid_input");
    }
}

mod scripting_commit {
    use super::*;

    #[test]
    fn numbers_the_blocks_and_maps_temporary_ids() {
        let (host, _) = workspace_host();
        let (project_id, chapter_id) = chapter_project(&host);
        let blocks = vec![
            block_of("N1", "narration", "a", ""),
            block_of("N2", "narration", "b", ""),
        ];

        let commit = commit_of(&host, project_id, &chapter_id, draft_of(blocks));

        let expected: BTreeMap<String, String> = [("N1", "B1"), ("N2", "B2")]
            .into_iter()
            .map(|(temp, id)| (temp.to_string(), id.to_string()))
            .collect();
        assert_eq!(commit.remap, expected);
        assert_eq!(commit.unit.chapter_id.as_deref(), Some(chapter_id.as_str()));
    }

    #[test]
    fn overwrites_the_blocks_of_an_earlier_commit() {
        let (host, folder) = workspace_host();
        let (project_id, chapter_id) = chapter_project(&host);
        let first = vec![
            block_of("N1", "narration", "a", ""),
            block_of("N2", "narration", "b", ""),
        ];
        commit_of(&host, project_id, &chapter_id, draft_of(first));

        let commit = commit_of(
            &host,
            project_id,
            &chapter_id,
            draft_of(vec![block_of("N1", "narration", "only", "")]),
        );

        assert_eq!(commit.remap["N1"], "B3");
        let body = read_unit_file(&folder, project_id, &chapter_id).unwrap();
        assert_eq!(body["blocks"].as_array().unwrap().len(), 1);
        assert_eq!(body["blocks"][0]["text"], "only");
    }

    #[test]
    fn adds_a_new_speaker_to_the_cast_once() {
        let (host, _) = workspace_host();
        let (project_id, chapter_id) = chapter_project(&host);
        let blocks = vec![
            block_of("N1", "dialogue", "a", "new:Mira"),
            block_of("N2", "dialogue", "b", "mira"),
        ];

        let commit = commit_of(&host, project_id, &chapter_id, draft_of(blocks));

        let cast = get_script(&host, project_id)["cast"].clone();
        assert_eq!(cast_names(&cast), vec!["Mira"]);
        assert_eq!(cast[0]["kind"], "extra");
        assert_eq!(whos_of(&commit), vec![cast[0]["id"].as_str().unwrap(); 2]);
    }

    #[test]
    fn matches_candidates_by_id_and_by_alias() {
        let (host, _) = workspace_host();
        let (project_id, chapter_id) = chapter_project(&host);
        let lan = Candidate {
            id: "kb1".to_string(),
            name: "Lan".to_string(),
            kind: "kb".to_string(),
            aliases: vec!["Lan Lan".to_string()],
        };
        let draft = ChapterDraft {
            blocks: vec![
                block_of("N1", "dialogue", "a", "kb1"),
                block_of("N2", "dialogue", "b", "lan lan"),
            ],
            candidates: vec![lan],
            ..ChapterDraft::default()
        };

        let commit = commit_of(&host, project_id, &chapter_id, draft);

        assert_eq!(whos_of(&commit), vec!["kb1", "kb1"]);
        let cast = get_script(&host, project_id)["cast"].clone();
        assert_eq!(cast_names(&cast), vec!["Lan"]);
        assert_eq!(cast[0]["kind"], "kb");
    }

    #[test]
    fn keeps_blank_and_narrator_speakers_out_of_cast() {
        let (host, _) = workspace_host();
        let (project_id, chapter_id) = chapter_project(&host);
        let narrator = Candidate {
            id: "narr".to_string(),
            name: "Narrator".to_string(),
            kind: "narrator".to_string(),
            aliases: Vec::new(),
        };
        let draft = ChapterDraft {
            blocks: vec![
                block_of("N1", "narration", "a", ""),
                block_of("N2", "narration", "b", "narr"),
            ],
            candidates: vec![narrator],
            ..ChapterDraft::default()
        };

        let commit = commit_of(&host, project_id, &chapter_id, draft);

        assert_eq!(whos_of(&commit), vec!["", "narr"]);
        assert_eq!(get_script(&host, project_id)["cast"], json!([]));
    }

    #[test]
    fn enlists_declared_cast_that_has_no_lines() {
        let (host, _) = workspace_host();
        let (project_id, chapter_id) = chapter_project(&host);
        let draft = ChapterDraft {
            new_cast: vec!["Extra One".to_string()],
            ..draft_of(vec![block_of("N1", "narration", "a", "")])
        };

        commit_of(&host, project_id, &chapter_id, draft);

        let cast = get_script(&host, project_id)["cast"].clone();
        assert_eq!(cast_names(&cast), vec!["Extra One"]);
    }

    #[test]
    fn refuses_a_unit_the_project_does_not_have() {
        let (host, _) = workspace_host();
        let (project_id, _) = chapter_project(&host);

        let result =
            scripting_of(&host).chapter_commit(project_id, "ghost", ChapterDraft::default());

        assert_eq!(error_code(result), "not_found");
    }

    #[test]
    fn needs_a_script_that_already_exists() {
        let (host, _) = workspace_host();
        let (project_id, chapters) = project_with_chapters(&host, &["One"]);

        let result =
            scripting_of(&host).chapter_commit(project_id, &chapters[0], ChapterDraft::default());

        assert_eq!(error_code(result), "not_found");
    }
}

mod scripting_review {
    use super::*;

    fn member(id: &str) -> CastMember {
        CastMember {
            id: id.to_string(),
            name: id.to_string(),
            kind: "extra".to_string(),
            c: 0,
        }
    }

    #[test]
    fn reports_each_kind_of_block_issue() {
        let types: Vec<String> = ["narration", "dialogue", "scene"]
            .map(String::from)
            .to_vec();
        let cast = [member("spk1")];
        let current = [block_of("B1", "narration", "a", "")];
        let basis = ReviewBasis {
            types: &types,
            cast: &cast,
            current: &current,
        };
        let negative = ScriptBlock {
            ms: -1,
            ..block_of("", "narration", "x", "")
        };
        let blocks = [
            block_of("B1", "narration", "ok", ""),
            block_of("B1", "dialogue", "dup", "spk1"),
            block_of("B9", "narration", "x", ""),
            block_of("", "dialogue", "t", ""),
            block_of("", "dialogue", "t", "ghost"),
            block_of("", "scene", "", ""),
            block_of("", "music", "", ""),
            negative,
        ];

        let issues = validate_blocks(&basis, &blocks);

        let indexes: Vec<usize> = issues.iter().map(|issue| issue.index).collect();
        assert_eq!(indexes, vec![1, 2, 3, 4, 5, 6, 7]);
        let errors: Vec<&str> = issues.iter().map(|issue| issue.error.as_str()).collect();
        assert!(errors[0].contains("used more than once"));
        assert!(errors[1].contains("not in the unit"));
        assert!(errors[2].contains("needs who"));
        assert!(errors[3].contains("not in the cast"));
        assert!(errors[4].contains("needs loc"));
        assert!(errors[5].contains("not allowed"));
        assert!(errors[6].contains("ms must be"));
    }
}
