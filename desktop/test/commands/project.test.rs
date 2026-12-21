use crate::features::novel::files::COVER_MAX_BYTES;
use crate::testing::host::CommandHost;
use crate::testing::library::png_bytes;
use crate::testing::novels::code_of;
use crate::testing::novels::workspace_host;
use crate::testing::projects::create_novel;
use crate::testing::projects::create_project;
use crate::testing::projects::create_project_for;
use crate::testing::projects::data_url;
use crate::testing::projects::jpeg_bytes;
use crate::testing::projects::list_projects;
use crate::testing::projects::project_id_of;
use crate::testing::projects::project_input;
use crate::testing::projects::project_named;
use crate::testing::projects::tick;
use serde_json::Value;
use serde_json::json;
use std::fs;
use std::path::Path;

const DEFAULT_ART_STYLE: &str = "xianxia-anime";

fn create_with(host: &CommandHost, overrides: Value) -> Result<Value, Value> {
    let mut input = project_input("Audio");
    for (key, value) in overrides.as_object().unwrap() {
        input[key] = value.clone();
    }
    host.invoke("project_create", json!({ "input": input }))
}

fn cover_files(folder: &Path) -> Vec<String> {
    let Ok(projects) = fs::read_dir(folder.join("projects")) else {
        return Vec::new();
    };
    let mut files = Vec::new();
    for project in projects {
        let project = project.unwrap();
        for entry in fs::read_dir(project.path()).unwrap() {
            let name = entry.unwrap().file_name().to_string_lossy().into_owned();
            if name.starts_with("cover.") {
                files.push(format!("{}/{name}", project.file_name().to_string_lossy()));
            }
        }
    }
    files
}

fn write_file(folder: &Path, relative: &str, bytes: &[u8]) {
    let path = folder.join(relative);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, bytes).unwrap();
}

mod project_create {
    use super::*;

    #[test]
    fn creates_a_trimmed_project_with_its_folder() {
        let (host, folder) = workspace_host();

        let created = host
            .invoke(
                "project_create",
                json!({ "input": {
                    "name": "  Audio Tale  ",
                    "template": "audiobook",
                    "description": "  first cut  ",
                } }),
            )
            .unwrap();

        let id = project_id_of(&created);
        assert_eq!(created["name"], "Audio Tale");
        assert_eq!(created["description"], "first cut");
        assert_eq!(created["folder"], format!("projects/{id}"));
        assert_eq!(created["template"], "audiobook");
        assert_eq!(created["archived"], false);
        assert_eq!(created["novelId"], Value::Null);
        assert_eq!(created["srcKind"], Value::Null);
        assert_eq!(created["artStyle"], DEFAULT_ART_STYLE);
        assert_eq!(
            created["modules"],
            json!([
                "scripting",
                "lookbook",
                "audiobook",
                "storybook",
                "exporter"
            ])
        );
        assert!(folder.join("projects").join(id.to_string()).is_dir());
        assert_eq!(list_projects(&host), vec![created]);
    }

    #[test]
    fn keeps_a_given_art_style_and_defaults_blank() {
        let (host, _) = workspace_host();

        let styled = create_with(&host, json!({ "artStyle": "  ink-wash  " })).unwrap();
        let blank = create_with(&host, json!({ "artStyle": "   " })).unwrap();

        assert_eq!(styled["artStyle"], "ink-wash");
        assert_eq!(blank["artStyle"], DEFAULT_ART_STYLE);
    }

    #[test]
    fn rejects_a_blank_name_and_a_disabled_template() {
        let (host, folder) = workspace_host();

        for overrides in [
            json!({ "name": "   " }),
            json!({ "template": "filmseries" }),
            json!({ "template": "unknown" }),
        ] {
            let result = create_with(&host, overrides);

            assert_eq!(code_of(result), "invalid_input");
        }
        assert!(list_projects(&host).is_empty());
        assert_eq!(
            fs::read_dir(folder.join("projects")).map_or(0, Iterator::count),
            0
        );
    }

    #[test]
    fn links_a_novel_with_its_original_text_by_default() {
        let (host, _) = workspace_host();
        let novel = create_novel(&host, "ZH");

        let created = create_project_for(&host, "Audio", novel["id"].as_i64().unwrap());

        assert_eq!(created["novelId"], novel["id"]);
        assert_eq!(created["novelMissing"], false);
        assert_eq!(created["srcKind"], "original");
        assert_eq!(created["srcLang"], novel["lang"]);
    }

    #[test]
    fn links_a_translation_in_the_requested_language() {
        let (host, _) = workspace_host();
        let novel = create_novel(&host, "ZH");

        let created = create_with(
            &host,
            json!({ "novelId": novel["id"], "srcKind": "translation", "srcLang": " en " }),
        )
        .unwrap();

        assert_eq!(created["srcKind"], "translation");
        assert_eq!(created["srcLang"], "EN");
    }

    #[test]
    fn rejects_a_translation_without_a_usable_language() {
        let (host, _) = workspace_host();
        let novel = create_novel(&host, "EN");

        for lang in [json!(null), json!("EN"), json!("FR")] {
            let result = create_with(
                &host,
                json!({ "novelId": novel["id"], "srcKind": "translation", "srcLang": lang }),
            );

            assert_eq!(code_of(result), "invalid_input");
        }
        assert!(list_projects(&host).is_empty());
    }

    #[test]
    fn rejects_source_settings_that_do_not_fit() {
        let (host, _) = workspace_host();
        let novel = create_novel(&host, "ZH");

        let orphan = create_with(&host, json!({ "srcKind": "original" }));
        let unknown = create_with(
            &host,
            json!({ "novelId": novel["id"], "srcKind": "summary" }),
        );

        assert_eq!(code_of(orphan), "invalid_input");
        assert_eq!(code_of(unknown), "invalid_input");
        assert!(list_projects(&host).is_empty());
    }

    #[test]
    fn rejects_a_novel_that_does_not_exist() {
        let (host, folder) = workspace_host();

        let result = create_with(&host, json!({ "novelId": 999 }));

        assert_eq!(code_of(result), "novel_not_found");
        assert!(list_projects(&host).is_empty());
        assert_eq!(
            fs::read_dir(folder.join("projects")).map_or(0, Iterator::count),
            0
        );
    }

    #[test]
    fn gives_every_project_created_at_once_its_own_id() {
        let (host, folder) = workspace_host();

        let ids: Vec<i64> = (0..5)
            .map(|index| project_id_of(&create_project(&host, &format!("Audio {index}"))))
            .collect();

        let mut unique = ids.clone();
        unique.sort_unstable();
        unique.dedup();
        assert_eq!(unique.len(), ids.len());
        for id in ids {
            assert!(folder.join("projects").join(id.to_string()).is_dir());
        }
        assert_eq!(list_projects(&host).len(), 5);
    }

    #[test]
    fn flags_the_source_missing_once_novel_is_gone() {
        let (host, _) = workspace_host();
        let novel = create_novel(&host, "ZH");
        let created = create_project_for(&host, "Audio", novel["id"].as_i64().unwrap());

        host.invoke("novel_delete", json!({ "ids": [novel["id"]] }))
            .unwrap();

        let listed = project_named(&host, project_id_of(&created));
        assert_eq!(listed["novelMissing"], true);
        assert_eq!(listed["novelId"], novel["id"]);
    }

    #[test]
    fn commands_fail_without_an_open_workspace() {
        let host = CommandHost::new(Vec::new());
        host.manage_novel_services();

        let listed = host.invoke("project_list", json!({}));
        let created = host.invoke("project_create", json!({ "input": project_input("Audio") }));
        let counted = host.invoke("project_image_count", json!({ "projectId": 1 }));

        assert_eq!(code_of(listed), "no_workspace");
        assert_eq!(code_of(created), "no_workspace");
        assert_eq!(code_of(counted), "no_workspace");
    }
}

mod project_update {
    use super::*;

    fn update(host: &CommandHost, id: i64, patch: Value) -> Result<Value, Value> {
        host.invoke("project_update", json!({ "id": id, "patch": patch }))
    }

    #[test]
    fn patches_only_the_given_fields_and_trims_them() {
        let (host, _) = workspace_host();
        let id = project_id_of(&create_project(&host, "Audio"));
        tick();

        let renamed = update(&host, id, json!({ "name": "  Renamed  " })).unwrap();
        let described = update(&host, id, json!({ "description": "  notes  " })).unwrap();

        assert_eq!(renamed["name"], "Renamed");
        assert_eq!(renamed["description"], "");
        assert_eq!(described["name"], "Renamed");
        assert_eq!(described["description"], "notes");
        assert_eq!(described["artStyle"], DEFAULT_ART_STYLE);
        assert_eq!(project_named(&host, id), described);
    }

    #[test]
    fn moves_the_updated_time_forward() {
        let (host, _) = workspace_host();
        let created = create_project(&host, "Audio");
        tick();

        let updated = update(
            &host,
            project_id_of(&created),
            json!({ "description": "x" }),
        )
        .unwrap();

        assert!(updated["updatedAt"].as_str() > created["updatedAt"].as_str());
        assert_eq!(updated["createdAt"], created["createdAt"]);
    }

    #[test]
    fn sets_the_art_style_and_falls_back_when_blank() {
        let (host, _) = workspace_host();
        let id = project_id_of(&create_project(&host, "Audio"));

        let styled = update(&host, id, json!({ "artStyle": "ink-wash" })).unwrap();
        let blank = update(&host, id, json!({ "artStyle": "  " })).unwrap();

        assert_eq!(styled["artStyle"], "ink-wash");
        assert_eq!(blank["artStyle"], DEFAULT_ART_STYLE);
    }

    #[test]
    fn rejects_a_blank_name_and_keeps_the_project() {
        let (host, _) = workspace_host();
        let created = create_project(&host, "Audio");

        let result = update(&host, project_id_of(&created), json!({ "name": "  " }));

        assert_eq!(code_of(result), "invalid_input");
        assert_eq!(project_named(&host, project_id_of(&created)), created);
    }

    #[test]
    fn reports_a_project_that_does_not_exist() {
        let (host, _) = workspace_host();

        let result = update(&host, 404, json!({ "name": "Ghost" }));

        assert_eq!(code_of(result), "not_found");
    }
}

mod project_archive {
    use super::*;

    fn archive(host: &CommandHost, ids: &[i64], archived: bool) {
        host.invoke(
            "project_archive",
            json!({ "ids": ids, "archived": archived }),
        )
        .unwrap();
    }

    #[test]
    fn archives_and_restores_the_selected_projects_only() {
        let (host, _) = workspace_host();
        let first = project_id_of(&create_project(&host, "First"));
        let second = project_id_of(&create_project(&host, "Second"));
        let third = project_id_of(&create_project(&host, "Third"));

        archive(&host, &[first, second], true);

        assert_eq!(project_named(&host, first)["archived"], true);
        assert_eq!(project_named(&host, second)["archived"], true);
        assert_eq!(project_named(&host, third)["archived"], false);

        archive(&host, &[first], false);

        assert_eq!(project_named(&host, first)["archived"], false);
        assert_eq!(project_named(&host, second)["archived"], true);
    }

    #[test]
    fn ignores_ids_that_do_not_exist() {
        let (host, _) = workspace_host();
        let id = project_id_of(&create_project(&host, "Audio"));

        archive(&host, &[id, 404], true);

        assert_eq!(project_named(&host, id)["archived"], true);
        assert_eq!(list_projects(&host).len(), 1);
    }

    #[test]
    fn keeps_folder_and_cover_of_an_archived_one() {
        let (host, folder) = workspace_host();
        let id = project_id_of(&create_project(&host, "Audio"));
        let cover = data_url("image/png", &png_bytes(2, 2));
        host.invoke("project_cover_set", json!({ "id": id, "dataUrl": cover }))
            .unwrap();

        archive(&host, &[id], true);

        assert!(folder.join("projects").join(id.to_string()).is_dir());
        assert_eq!(
            host.invoke("project_cover_get", json!({ "id": id }))
                .unwrap(),
            json!(cover)
        );
    }
}

mod project_delete {
    use super::*;

    fn delete(host: &CommandHost, ids: &[i64]) -> Value {
        host.invoke("project_delete", json!({ "ids": ids }))
            .unwrap()
    }

    #[test]
    fn removes_the_project_with_its_files_and_cover() {
        let (host, folder) = workspace_host();
        let id = project_id_of(&create_project(&host, "Audio"));
        write_file(&folder, &format!("projects/{id}/scenes/one.png"), b"x");
        let cover = data_url("image/png", &png_bytes(2, 2));
        host.invoke("project_cover_set", json!({ "id": id, "dataUrl": cover }))
            .unwrap();

        let removed = delete(&host, &[id]);

        assert_eq!(removed, 1);
        assert!(list_projects(&host).is_empty());
        assert!(!folder.join("projects").join(id.to_string()).exists());
        assert!(cover_files(&folder).is_empty());
    }

    #[test]
    fn deletes_many_at_once_and_keeps_the_others() {
        let (host, folder) = workspace_host();
        let first = project_id_of(&create_project(&host, "First"));
        let second = project_id_of(&create_project(&host, "Second"));
        let kept = project_id_of(&create_project(&host, "Kept"));

        let removed = delete(&host, &[first, second]);

        assert_eq!(removed, 2);
        let remaining: Vec<i64> = list_projects(&host).iter().map(project_id_of).collect();
        assert_eq!(remaining, vec![kept]);
        assert!(folder.join("projects").join(kept.to_string()).is_dir());
    }

    #[test]
    fn counts_a_repeated_id_and_an_unknown_id_once_or_not() {
        let (host, _) = workspace_host();
        let id = project_id_of(&create_project(&host, "Audio"));

        let removed = delete(&host, &[id, id, 404]);
        let nothing = delete(&host, &[404]);

        assert_eq!(removed, 1);
        assert_eq!(nothing, 0);
    }

    #[test]
    fn leaves_the_novel_untouched() {
        let (host, _) = workspace_host();
        let novel = create_novel(&host, "ZH");
        let id = project_id_of(&create_project_for(
            &host,
            "Audio",
            novel["id"].as_i64().unwrap(),
        ));

        delete(&host, &[id]);

        let novels = host.invoke("novel_list", json!({})).unwrap();
        assert_eq!(novels.as_array().unwrap().len(), 1);
    }
}

mod project_open {
    use super::*;

    #[test]
    fn moves_the_opened_time_and_nothing_else() {
        let (host, _) = workspace_host();
        let created = create_project(&host, "Audio");
        tick();

        let opened = host
            .invoke("project_open", json!({ "id": created["id"] }))
            .unwrap();

        assert!(opened["openedAt"].as_str() > created["openedAt"].as_str());
        assert_eq!(opened["updatedAt"], created["updatedAt"]);
        assert_eq!(opened["name"], created["name"]);
        assert_eq!(project_named(&host, project_id_of(&created)), opened);
    }

    #[test]
    fn reports_a_project_that_does_not_exist() {
        let (host, _) = workspace_host();

        let result = host.invoke("project_open", json!({ "id": 404 }));

        assert_eq!(code_of(result), "not_found");
    }
}

mod project_cover {
    use super::*;

    fn set_cover(host: &CommandHost, id: i64, url: &str) -> Result<Value, Value> {
        host.invoke("project_cover_set", json!({ "id": id, "dataUrl": url }))
    }

    fn get_cover(host: &CommandHost, id: i64) -> Value {
        host.invoke("project_cover_get", json!({ "id": id }))
            .unwrap()
    }

    #[test]
    fn has_no_cover_until_one_is_set() {
        let (host, _) = workspace_host();
        let id = project_id_of(&create_project(&host, "Audio"));

        assert_eq!(get_cover(&host, id), Value::Null);
    }

    #[test]
    fn stores_the_cover_and_returns_the_same_data_url() {
        let (host, folder) = workspace_host();
        let created = create_project(&host, "Audio");
        let id = project_id_of(&created);
        let url = data_url("image/png", &png_bytes(4, 4));
        tick();

        let updated = set_cover(&host, id, &url).unwrap();

        assert_eq!(get_cover(&host, id), json!(url));
        assert!(updated["updatedAt"].as_str() > created["updatedAt"].as_str());
        assert_eq!(cover_files(&folder), vec![format!("{id}/cover.png")]);
    }

    #[test]
    fn replaces_a_cover_of_another_type_without_leftovers() {
        let (host, folder) = workspace_host();
        let id = project_id_of(&create_project(&host, "Audio"));
        set_cover(&host, id, &data_url("image/png", &png_bytes(2, 2))).unwrap();
        let jpeg = data_url("image/jpeg", &jpeg_bytes());

        set_cover(&host, id, &jpeg).unwrap();

        assert_eq!(get_cover(&host, id), json!(jpeg));
        assert_eq!(cover_files(&folder), vec![format!("{id}/cover.jpg")]);
    }

    #[test]
    fn clears_the_cover_and_keeps_the_project() {
        let (host, folder) = workspace_host();
        let id = project_id_of(&create_project(&host, "Audio"));
        set_cover(&host, id, &data_url("image/png", &png_bytes(2, 2))).unwrap();

        let cleared = host
            .invoke("project_cover_clear", json!({ "id": id }))
            .unwrap();

        assert_eq!(cleared["id"], id);
        assert_eq!(get_cover(&host, id), Value::Null);
        assert!(cover_files(&folder).is_empty());
        assert_eq!(list_projects(&host).len(), 1);
    }

    #[test]
    fn rejects_a_cover_that_is_not_a_valid_image() {
        let (host, folder) = workspace_host();
        let id = project_id_of(&create_project(&host, "Audio"));
        let wrong_type = data_url("image/jpeg", &png_bytes(2, 2));

        for url in [
            "not a data url".to_string(),
            data_url("image/gif", b"GIF89a"),
            "data:image/png;base64,@@@".to_string(),
            wrong_type,
        ] {
            let result = set_cover(&host, id, &url);

            assert_eq!(code_of(result), "cover_invalid");
        }
        assert_eq!(get_cover(&host, id), Value::Null);
        assert!(cover_files(&folder).is_empty());
    }

    #[test]
    fn rejects_a_cover_over_the_size_limit() {
        let (host, _) = workspace_host();
        let id = project_id_of(&create_project(&host, "Audio"));
        let mut bytes = png_bytes(2, 2);
        bytes.resize(COVER_MAX_BYTES + 1, 0);

        let result = set_cover(&host, id, &data_url("image/png", &bytes));

        assert_eq!(code_of(result), "cover_too_large");
        assert_eq!(get_cover(&host, id), Value::Null);
    }

    #[test]
    fn reports_a_project_that_does_not_exist() {
        let (host, _) = workspace_host();
        let url = data_url("image/png", &png_bytes(2, 2));

        let read = host.invoke("project_cover_get", json!({ "id": 404 }));
        let written = set_cover(&host, 404, &url);
        let cleared = host.invoke("project_cover_clear", json!({ "id": 404 }));

        assert_eq!(code_of(read), "not_found");
        assert_eq!(code_of(written), "not_found");
        assert_eq!(code_of(cleared), "not_found");
    }
}

mod project_image_count {
    use super::*;

    fn count(host: &CommandHost, id: i64) -> Result<Value, Value> {
        host.invoke("project_image_count", json!({ "projectId": id }))
    }

    #[test]
    fn counts_images_in_nested_folders_only() {
        let (host, folder) = workspace_host();
        let id = project_id_of(&create_project(&host, "Audio"));
        for file in [
            "a.png",
            "scenes/b.JPG",
            "scenes/deep/c.webp",
            "scenes/deep/d.gif",
            "scenes/e.jpeg",
            "notes.txt",
            "scenes/script.json",
        ] {
            write_file(&folder, &format!("projects/{id}/{file}"), b"x");
        }

        assert_eq!(count(&host, id).unwrap(), 5);
    }

    #[test]
    fn counts_zero_for_a_project_without_images() {
        let (host, _) = workspace_host();
        let id = project_id_of(&create_project(&host, "Audio"));

        assert_eq!(count(&host, id).unwrap(), 0);
    }

    #[test]
    fn counts_zero_when_the_project_folder_is_gone() {
        let (host, folder) = workspace_host();
        let id = project_id_of(&create_project(&host, "Audio"));
        fs::remove_dir_all(folder.join("projects").join(id.to_string())).unwrap();

        assert_eq!(count(&host, id).unwrap(), 0);
    }

    #[test]
    fn does_not_count_images_of_another_project() {
        let (host, folder) = workspace_host();
        let first = project_id_of(&create_project(&host, "First"));
        let second = project_id_of(&create_project(&host, "Second"));
        write_file(&folder, &format!("projects/{second}/a.png"), b"x");

        assert_eq!(count(&host, first).unwrap(), 0);
        assert_eq!(count(&host, second).unwrap(), 1);
    }

    #[test]
    fn reports_a_project_that_does_not_exist() {
        let (host, _) = workspace_host();

        assert_eq!(code_of(count(&host, 404)), "not_found");
    }
}
