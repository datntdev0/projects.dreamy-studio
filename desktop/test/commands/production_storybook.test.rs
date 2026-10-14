use crate::features::library::images::IMAGE_MAX_BYTES;
use crate::testing::host::CommandHost;
use crate::testing::library::png_bytes;
use crate::testing::library::upload_image;
use crate::testing::library::upload_input;
use crate::testing::library::write_asset;
use crate::testing::library::write_sparse_asset;
use crate::testing::lookbook::book_json;
use crate::testing::lookbook::entry_json;
use crate::testing::lookbook::save_book;
use crate::testing::lookbook::variant_json;
use crate::testing::novels::code_of;
use crate::testing::novels::workspace_host;
use crate::testing::projects::tick;
use crate::testing::scripting::module_state;
use crate::testing::scripting::project_with_chapters;
use crate::testing::storybook::BLOCK_MS;
use crate::testing::storybook::VoicedChapter;
use crate::testing::storybook::block_start;
use crate::testing::storybook::chapter_of;
use crate::testing::storybook::chapter_total;
use crate::testing::storybook::clear_image;
use crate::testing::storybook::delete_storybook;
use crate::testing::storybook::detail_of;
use crate::testing::storybook::draft_json;
use crate::testing::storybook::get_storybook;
use crate::testing::storybook::image_files;
use crate::testing::storybook::import_file_image;
use crate::testing::storybook::import_library_image;
use crate::testing::storybook::png_file;
use crate::testing::storybook::read_sheet_file;
use crate::testing::storybook::save_beats;
use crate::testing::storybook::save_beats_for;
use crate::testing::storybook::save_halves;
use crate::testing::storybook::sheet_path;
use crate::testing::storybook::silent_chapter;
use crate::testing::storybook::storybook_dir;
use crate::testing::storybook::voiced_chapter;
use serde_json::Value;
use serde_json::json;
use std::fs;
use std::path::PathBuf;

const BASE: &str = "base";
const BLOCK_COUNT: usize = 4;
const HERO: &str = "e-hero";
const NO_AUDIO: &str = "chapter has no audio yet";
const NO_RANGE: &str = "no valid beat range";
const OUTFIT: &str = "v-1";
const TOWN: &str = "e-town";

fn beats_of(chapter: &Value) -> Vec<Value> {
    chapter["beats"].as_array().unwrap().clone()
}

fn chaptered() -> (CommandHost, PathBuf, VoicedChapter) {
    let (host, folder) = workspace_host();
    let chapter = voiced_chapter(&host, BLOCK_COUNT);
    (host, folder, chapter)
}

fn image_of(chapter: &Value, index: usize) -> Value {
    chapter["beats"][index]["image"].clone()
}

fn lookbook_with_hero_and_town(host: &CommandHost, project_id: i64) {
    let mut hero = entry_json(
        HERO,
        "character",
        vec![variant_json(BASE, true, 0), variant_json(OUTFIT, false, 0)],
    );
    hero["name"] = json!("Hero");
    let town = entry_json(TOWN, "location", vec![variant_json(BASE, true, 0)]);
    save_book(host, project_id, book_json(vec![hero, town])).unwrap();
}

fn module_of(host: &CommandHost, chapter: &VoicedChapter) -> Value {
    module_state(host, chapter.project_id, "storybook")
}

fn stored_beat(folder: &std::path::Path, chapter: &VoicedChapter, index: usize) -> Value {
    read_sheet_file(folder, chapter.project_id, &chapter.unit_id).unwrap()["beats"][index].clone()
}

mod storybook_save {
    use super::*;

    #[test]
    fn rejects_a_chapter_without_audio() {
        let (host, folder) = workspace_host();
        let chapter = silent_chapter(&host, BLOCK_COUNT);

        let result = save_halves_result(&host, &chapter);

        assert_eq!(detail_of(result), NO_AUDIO);
        assert!(read_sheet_file(&folder, chapter.project_id, &chapter.unit_id).is_none());
    }

    #[test]
    fn rejects_a_chapter_without_a_script() {
        let (host, folder) = workspace_host();
        let (project_id, chapters) = project_with_chapters(&host, &["One"]);

        let result = save_beats_for(
            &host,
            project_id,
            &chapters[0],
            vec![draft_json("b1", "b2")],
        );

        assert_eq!(detail_of(result), NO_AUDIO);
        assert!(read_sheet_file(&folder, project_id, &chapters[0]).is_none());
    }

    #[test]
    fn times_the_beats_from_the_audio() {
        let (host, _, chapter) = chaptered();

        let saved = save_halves(&host, &chapter);

        let beats = beats_of(&saved);
        assert_eq!(beats.len(), 2);
        assert_eq!(beats[0]["no"], 1);
        assert_eq!(beats[0]["from"], chapter.block(0));
        assert_eq!(beats[0]["to"], chapter.block(1));
        assert_eq!(beats[0]["startMs"], 0);
        assert_eq!(beats[0]["endMs"], block_start(2));
        assert_eq!(beats[1]["no"], 2);
        assert_eq!(beats[1]["from"], chapter.block(2));
        assert_eq!(beats[1]["to"], chapter.block(3));
        assert_eq!(beats[1]["startMs"], block_start(2));
        assert_eq!(beats[1]["endMs"], chapter_total(BLOCK_COUNT));
        assert_eq!(saved["totalMs"], chapter_total(BLOCK_COUNT));
    }

    #[test]
    fn names_each_scene_after_the_chapter_and_beat() {
        let (host, _, chapter) = chaptered();
        let key: String = chapter.unit_id.chars().take(12).collect();

        let saved = save_halves(&host, &chapter);

        assert_eq!(saved["beats"][0]["sceneId"], format!("bk{key}b1"));
        assert_eq!(saved["beats"][1]["sceneId"], format!("bk{key}b2"));
    }

    #[test]
    fn returns_what_a_later_get_lists() {
        let (host, _, chapter) = chaptered();

        let saved = save_halves(&host, &chapter);

        assert_eq!(chapter_of(&host, &chapter), saved);
    }

    #[test]
    fn writes_the_sheet_under_the_storybook_folder() {
        let (host, folder, chapter) = chaptered();

        save_halves(&host, &chapter);

        let sheet = read_sheet_file(&folder, chapter.project_id, &chapter.unit_id).unwrap();
        assert_eq!(sheet["chapterId"], chapter.unit_id);
        assert_eq!(sheet["totalMs"], chapter_total(BLOCK_COUNT));
        assert_eq!(sheet["beats"].as_array().unwrap().len(), 2);
        assert!(sheet_path(&folder, chapter.project_id, &chapter.unit_id).is_file());
    }

    #[test]
    fn drops_unknown_blocks_and_closes_the_gap() {
        let (host, _, chapter) = chaptered();

        let saved = save_beats(
            &host,
            &chapter,
            vec![
                draft_json(chapter.block(0), chapter.block(1)),
                draft_json(chapter.block(2), "missing"),
                draft_json(chapter.block(3), chapter.block(3)),
            ],
        )
        .unwrap();

        let beats = beats_of(&saved);
        assert_eq!(beats.len(), 2);
        assert_eq!(beats[0]["to"], chapter.block(2));
        assert_eq!(beats[1]["from"], chapter.block(3));
    }

    #[test]
    fn rejects_drafts_without_a_valid_range() {
        let (host, folder, chapter) = chaptered();

        for drafts in [vec![], vec![draft_json("missing", "gone")]] {
            let result = save_beats(&host, &chapter, drafts);

            assert_eq!(code_of(result.clone()), "invalid_input");
            assert_eq!(detail_of(result), NO_RANGE);
        }
        assert!(read_sheet_file(&folder, chapter.project_id, &chapter.unit_id).is_none());
    }

    #[test]
    fn replaces_the_previous_sheet() {
        let (host, _, chapter) = chaptered();
        save_halves(&host, &chapter);

        let saved = save_beats(
            &host,
            &chapter,
            vec![draft_json(chapter.block(0), chapter.block(3))],
        )
        .unwrap();

        assert_eq!(beats_of(&saved).len(), 1);
        assert_eq!(beats_of(&chapter_of(&host, &chapter)).len(), 1);
    }

    #[test]
    fn keeps_a_real_location_and_drops_a_blank_one() {
        let (host, folder, chapter) = chaptered();
        let mut blank = draft_json(chapter.block(0), chapter.block(0));
        blank["location"] = json!("  ");
        let mut null = draft_json(chapter.block(1), chapter.block(1));
        null["location"] = json!("null");
        let mut town = draft_json(chapter.block(2), chapter.block(3));
        town["location"] = json!(TOWN);

        save_beats(&host, &chapter, vec![blank, null, town]).unwrap();

        assert!(stored_beat(&folder, &chapter, 0)["location"].is_null());
        assert!(stored_beat(&folder, &chapter, 1)["location"].is_null());
        assert_eq!(stored_beat(&folder, &chapter, 2)["location"], TOWN);
    }

    #[test]
    fn keeps_variants_only_for_referenced_entries() {
        let (host, folder, chapter) = chaptered();
        let mut first = draft_json(chapter.block(0), chapter.block(1));
        first["characters"] = json!([HERO]);
        first["location"] = json!(TOWN);
        first["variants"] = json!({ HERO: OUTFIT, "villain": "v-2", TOWN: BASE });
        let mut second = draft_json(chapter.block(2), chapter.block(3));
        second["characters"] = json!([HERO]);
        second["variants"] = json!({ HERO: "  " });

        save_beats(&host, &chapter, vec![first, second]).unwrap();

        assert_eq!(
            stored_beat(&folder, &chapter, 0)["variants"],
            json!({ HERO: OUTFIT, TOWN: BASE })
        );
        assert_eq!(stored_beat(&folder, &chapter, 1)["variants"], json!({}));
    }

    #[test]
    fn keeps_the_image_of_a_beat_with_the_same_range() {
        let (host, folder, chapter) = chaptered();
        save_halves(&host, &chapter);
        let source = png_file(&host, "frame.png");
        let imported = import_file_image(&host, &chapter, 1, &source).unwrap();

        let saved = save_halves(&host, &chapter);

        assert_eq!(image_of(&saved, 0), image_of(&imported, 0));
        assert!(image_of(&saved, 0).is_string());
        assert!(image_of(&saved, 1).is_null());
        assert!(stored_beat(&folder, &chapter, 0)["image"].is_string());
    }

    #[test]
    fn drops_the_image_when_the_range_changes() {
        let (host, folder, chapter) = chaptered();
        save_halves(&host, &chapter);
        import_file_image(&host, &chapter, 1, &png_file(&host, "frame.png")).unwrap();

        let saved = save_beats(
            &host,
            &chapter,
            vec![
                draft_json(chapter.block(0), chapter.block(0)),
                draft_json(chapter.block(1), chapter.block(3)),
            ],
        )
        .unwrap();

        assert!(image_of(&saved, 0).is_null());
        assert_eq!(image_files(&folder, chapter.project_id).len(), 1);
    }

    #[test]
    fn rejects_a_malformed_chapter_id() {
        let (host, _, chapter) = chaptered();

        for chapter_id in ["../escape", "a b", "x/y", ""] {
            let result = save_beats_for(
                &host,
                chapter.project_id,
                chapter_id,
                vec![draft_json("b1", "b2")],
            );

            assert_eq!(
                code_of(result),
                "invalid_input",
                "chapter id {chapter_id:?}"
            );
        }
    }

    #[test]
    fn fails_for_an_unknown_project() {
        let (host, _) = workspace_host();

        let result = save_beats_for(&host, 999, "c1", vec![draft_json("b1", "b2")]);

        assert_eq!(code_of(result), "not_found");
    }

    fn save_halves_result(host: &CommandHost, chapter: &VoicedChapter) -> Result<Value, Value> {
        save_beats(
            host,
            chapter,
            vec![
                draft_json(chapter.block(0), chapter.block(1)),
                draft_json(chapter.block(2), chapter.block(3)),
            ],
        )
    }
}

mod storybook_get {
    use super::*;

    #[test]
    fn lists_the_chapter_with_timed_blocks_and_no_beats() {
        let (host, _, chapter) = chaptered();

        let book = get_storybook(&host, chapter.project_id);

        let listed = book["chapters"].as_array().unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0]["id"], chapter.unit_id);
        assert_eq!(listed[0]["beats"], json!([]));
        assert_eq!(listed[0]["totalMs"], 0);
        let blocks = listed[0]["blocks"].as_array().unwrap();
        assert_eq!(blocks.len(), BLOCK_COUNT);
        for (index, block) in blocks.iter().enumerate() {
            assert_eq!(block["id"], chapter.block(index));
            assert_eq!(block["startMs"], block_start(index));
            assert_eq!(block["endMs"], block_start(index) + BLOCK_MS);
            assert_eq!(block["text"], format!("Line {}", chapter.block(index)));
        }
        assert_eq!(book["entries"], json!([]));
    }

    #[test]
    fn lists_no_blocks_before_the_audio_exists() {
        let (host, _) = workspace_host();
        let chapter = silent_chapter(&host, BLOCK_COUNT);

        let listed = chapter_of(&host, &chapter);

        assert_eq!(listed["blocks"], json!([]));
        assert_eq!(listed["beats"], json!([]));
    }

    #[test]
    fn lists_the_lookbook_entries_with_their_variants() {
        let (host, _, chapter) = chaptered();
        lookbook_with_hero_and_town(&host, chapter.project_id);

        let book = get_storybook(&host, chapter.project_id);

        assert_eq!(
            book["entries"],
            json!([
                {
                    "id": HERO,
                    "kind": "character",
                    "name": "Hero",
                    "image": null,
                    "variants": [
                        { "id": BASE, "name": BASE, "base": true },
                        { "id": OUTFIT, "name": OUTFIT, "base": false },
                    ],
                },
                {
                    "id": TOWN,
                    "kind": "location",
                    "name": TOWN,
                    "image": null,
                    "variants": [{ "id": BASE, "name": BASE, "base": true }],
                },
            ])
        );
    }

    #[test]
    fn resolves_cast_and_place_with_their_base_looks() {
        let (host, _, chapter) = chaptered();
        lookbook_with_hero_and_town(&host, chapter.project_id);
        let mut first = draft_json(chapter.block(0), chapter.block(3));
        first["characters"] = json!(["hero", "ghost"]);
        first["location"] = json!(TOWN);

        save_beats(&host, &chapter, vec![first]).unwrap();

        let beat = chapter_of(&host, &chapter)["beats"][0].clone();
        assert_eq!(beat["cast"], json!([HERO]));
        assert_eq!(beat["place"], TOWN);
        assert_eq!(beat["variants"], json!({ HERO: BASE, TOWN: BASE }));
    }

    #[test]
    fn keeps_the_chosen_variant_of_a_cast_member() {
        let (host, _, chapter) = chaptered();
        lookbook_with_hero_and_town(&host, chapter.project_id);
        let mut first = draft_json(chapter.block(0), chapter.block(3));
        first["characters"] = json!([HERO]);
        first["variants"] = json!({ HERO: OUTFIT });

        save_beats(&host, &chapter, vec![first]).unwrap();

        let beat = chapter_of(&host, &chapter)["beats"][0].clone();
        assert_eq!(beat["variants"], json!({ HERO: OUTFIT }));
    }

    #[test]
    fn hides_an_image_whose_file_disappeared() {
        let (host, folder, chapter) = chaptered();
        save_halves(&host, &chapter);
        let imported =
            import_file_image(&host, &chapter, 1, &png_file(&host, "frame.png")).unwrap();
        let stored = PathBuf::from(image_of(&imported, 0).as_str().unwrap());

        fs::remove_file(&stored).unwrap();

        assert!(image_of(&chapter_of(&host, &chapter), 0).is_null());
        assert!(stored_beat(&folder, &chapter, 0)["image"].is_string());
    }

    #[test]
    fn fails_for_an_unknown_project() {
        let (host, _) = workspace_host();

        let result = host.invoke("production_storybook_get", json!({ "projectId": 999 }));

        assert_eq!(code_of(result), "not_found");
    }

    #[test]
    fn fails_without_an_open_workspace() {
        let host = CommandHost::new(Vec::new());
        host.manage_novel_services();

        let got = host.invoke("production_storybook_get", json!({ "projectId": 1 }));
        let saved = save_beats_for(&host, 1, "c1", vec![draft_json("b1", "b2")]);
        let deleted = delete_storybook(&host, 1);

        assert_eq!(code_of(got), "no_workspace");
        assert_eq!(code_of(saved), "no_workspace");
        assert_eq!(code_of(deleted), "no_workspace");
    }
}

mod storybook_import {
    use super::*;

    #[test]
    fn copies_a_file_under_the_scene_folder() {
        let (host, folder, chapter) = chaptered();
        let saved = save_halves(&host, &chapter);
        let source = png_file(&host, "Frame.PNG");

        let imported = import_file_image(&host, &chapter, 2, &source).unwrap();

        let stored = PathBuf::from(image_of(&imported, 1).as_str().unwrap());
        let scene = saved["beats"][1]["sceneId"].as_str().unwrap();
        assert!(
            stored.starts_with(
                storybook_dir(&folder, chapter.project_id)
                    .join("images")
                    .join(scene)
            )
        );
        assert_eq!(stored.extension().unwrap(), "png");
        assert_eq!(fs::read(&stored).unwrap(), png_bytes(4, 3));
        assert!(image_of(&imported, 0).is_null());
        assert!(source.exists());
    }

    #[test]
    fn imports_a_library_image() {
        let (host, folder, chapter) = chaptered();
        save_halves(&host, &chapter);
        let uploaded = upload_image(&host, "cover.png", upload_input(None, &[])).unwrap();

        let imported =
            import_library_image(&host, &chapter, 1, uploaded["id"].as_i64().unwrap()).unwrap();

        assert!(image_of(&imported, 0).is_string());
        assert_eq!(image_files(&folder, chapter.project_id).len(), 1);
    }

    #[test]
    fn keeps_the_replaced_file_on_disk() {
        let (host, folder, chapter) = chaptered();
        save_halves(&host, &chapter);
        let first = import_file_image(&host, &chapter, 1, &png_file(&host, "a.png")).unwrap();
        tick();

        let second = import_file_image(&host, &chapter, 1, &png_file(&host, "b.png")).unwrap();

        assert_ne!(image_of(&first, 0), image_of(&second, 0));
        assert_eq!(image_files(&folder, chapter.project_id).len(), 2);
    }

    #[test]
    fn rejects_a_file_that_is_not_an_image_type() {
        let (host, folder, chapter) = chaptered();
        save_halves(&host, &chapter);
        let text = write_asset(&host, "notes.txt", b"hello");
        let bare = write_asset(&host, "noext", &png_bytes(4, 3));

        for source in [text, bare] {
            let result = import_file_image(&host, &chapter, 1, &source);

            assert_eq!(code_of(result), "invalid_input");
        }
        assert!(image_files(&folder, chapter.project_id).is_empty());
        assert!(image_of(&chapter_of(&host, &chapter), 0).is_null());
    }

    #[test]
    fn rejects_bytes_that_do_not_match_the_extension() {
        let (host, folder, chapter) = chaptered();
        save_halves(&host, &chapter);
        let fake = write_asset(&host, "fake.png", b"not an image at all");

        let result = import_file_image(&host, &chapter, 1, &fake);

        assert_eq!(code_of(result), "invalid_input");
        assert!(image_files(&folder, chapter.project_id).is_empty());
    }

    #[test]
    fn rejects_an_image_over_the_size_limit() {
        let (host, folder, chapter) = chaptered();
        save_halves(&host, &chapter);
        let huge = write_sparse_asset(&host, "huge.png", IMAGE_MAX_BYTES as u64 + 1);

        let result = import_file_image(&host, &chapter, 1, &huge);

        assert_eq!(code_of(result), "invalid_input");
        assert!(image_files(&folder, chapter.project_id).is_empty());
    }

    #[test]
    fn fails_with_io_when_the_file_is_missing() {
        let (host, folder, chapter) = chaptered();
        save_halves(&host, &chapter);
        let missing = host.root().join("assets").join("gone.png");

        let result = import_file_image(&host, &chapter, 1, &missing);

        assert_eq!(code_of(result), "io");
        assert!(image_files(&folder, chapter.project_id).is_empty());
    }

    #[test]
    fn rejects_an_unknown_library_image() {
        let (host, folder, chapter) = chaptered();
        save_halves(&host, &chapter);

        let result = import_library_image(&host, &chapter, 1, 404);

        assert_eq!(code_of(result), "invalid_input");
        assert!(image_files(&folder, chapter.project_id).is_empty());
    }

    #[test]
    fn rejects_a_beat_that_does_not_exist() {
        let (host, _, chapter) = chaptered();
        save_halves(&host, &chapter);
        let source = png_file(&host, "frame.png");

        let result = import_file_image(&host, &chapter, 9, &source);

        assert_eq!(detail_of(result), "beat 9 does not exist");
    }

    #[test]
    fn rejects_a_chapter_that_has_no_beats_yet() {
        let (host, folder, chapter) = chaptered();
        let source = png_file(&host, "frame.png");

        let result = import_file_image(&host, &chapter, 1, &source);

        assert_eq!(code_of(result), "invalid_input");
        assert!(image_files(&folder, chapter.project_id).is_empty());
    }

    #[test]
    fn rejects_a_malformed_chapter_id() {
        let (host, _, chapter) = chaptered();
        let source = png_file(&host, "frame.png");

        for chapter_id in ["../escape", "a b", ""] {
            let moved = VoicedChapter {
                project_id: chapter.project_id,
                unit_id: chapter_id.to_string(),
                block_ids: Vec::new(),
            };

            let result = import_file_image(&host, &moved, 1, &source);

            assert_eq!(
                code_of(result),
                "invalid_input",
                "chapter id {chapter_id:?}"
            );
        }
    }

    #[test]
    fn fails_for_an_unknown_project() {
        let (host, _) = workspace_host();
        let source = png_file(&host, "frame.png");
        let chapter = VoicedChapter {
            project_id: 999,
            unit_id: "c1".to_string(),
            block_ids: Vec::new(),
        };

        let result = import_file_image(&host, &chapter, 1, &source);

        assert_eq!(code_of(result), "not_found");
    }
}

mod storybook_clear {
    use super::*;

    #[test]
    fn drops_the_image_but_keeps_the_file() {
        let (host, folder, chapter) = chaptered();
        save_halves(&host, &chapter);
        import_file_image(&host, &chapter, 1, &png_file(&host, "frame.png")).unwrap();

        let cleared = clear_image(&host, &chapter, 1).unwrap();

        assert!(image_of(&cleared, 0).is_null());
        assert!(stored_beat(&folder, &chapter, 0)["image"].is_null());
        assert_eq!(image_files(&folder, chapter.project_id).len(), 1);
    }

    #[test]
    fn leaves_the_other_beats_untouched() {
        let (host, _, chapter) = chaptered();
        save_halves(&host, &chapter);
        import_file_image(&host, &chapter, 1, &png_file(&host, "a.png")).unwrap();
        import_file_image(&host, &chapter, 2, &png_file(&host, "b.png")).unwrap();

        let cleared = clear_image(&host, &chapter, 1).unwrap();

        assert!(image_of(&cleared, 0).is_null());
        assert!(image_of(&cleared, 1).is_string());
    }

    #[test]
    fn accepts_a_beat_that_has_no_image() {
        let (host, _, chapter) = chaptered();
        save_halves(&host, &chapter);

        let cleared = clear_image(&host, &chapter, 2).unwrap();

        assert!(image_of(&cleared, 1).is_null());
    }

    #[test]
    fn rejects_a_beat_without_creating_a_sheet() {
        let (host, folder, chapter) = chaptered();

        let result = clear_image(&host, &chapter, 1);

        assert_eq!(code_of(result), "invalid_input");
        assert!(read_sheet_file(&folder, chapter.project_id, &chapter.unit_id).is_none());
    }

    #[test]
    fn rejects_a_beat_that_does_not_exist() {
        let (host, _, chapter) = chaptered();
        save_halves(&host, &chapter);

        let result = clear_image(&host, &chapter, 9);

        assert_eq!(detail_of(result), "beat 9 does not exist");
    }

    #[test]
    fn fails_for_an_unknown_project() {
        let (host, _) = workspace_host();
        let chapter = VoicedChapter {
            project_id: 999,
            unit_id: "c1".to_string(),
            block_ids: Vec::new(),
        };

        let result = clear_image(&host, &chapter, 1);

        assert_eq!(code_of(result), "not_found");
    }
}

mod storybook_delete {
    use super::*;

    #[test]
    fn removes_the_sheets_and_the_images() {
        let (host, folder, chapter) = chaptered();
        save_halves(&host, &chapter);
        import_file_image(&host, &chapter, 1, &png_file(&host, "frame.png")).unwrap();

        delete_storybook(&host, chapter.project_id).unwrap();

        assert!(!storybook_dir(&folder, chapter.project_id).exists());
        assert_eq!(chapter_of(&host, &chapter)["beats"], json!([]));
    }

    #[test]
    fn keeps_the_script_and_the_audio() {
        let (host, folder, chapter) = chaptered();
        save_halves(&host, &chapter);
        let project_dir = folder.join("projects").join(chapter.project_id.to_string());

        delete_storybook(&host, chapter.project_id).unwrap();

        assert!(project_dir.join("scripting").join("script.json").is_file());
        assert!(project_dir.join("audiobook").is_dir());
        let blocks = chapter_of(&host, &chapter)["blocks"].clone();
        assert_eq!(blocks.as_array().unwrap().len(), BLOCK_COUNT);
    }

    #[test]
    fn succeeds_when_there_is_nothing_to_delete() {
        let (host, _, chapter) = chaptered();

        let first = delete_storybook(&host, chapter.project_id);
        let second = delete_storybook(&host, chapter.project_id);

        assert!(first.unwrap().is_null());
        assert!(second.unwrap().is_null());
    }

    #[test]
    fn fails_for_an_unknown_project() {
        let (host, _) = workspace_host();

        let result = delete_storybook(&host, 999);

        assert_eq!(code_of(result), "not_found");
    }
}

mod storybook_progress {
    use super::*;

    #[test]
    fn starts_idle() {
        let (host, _, chapter) = chaptered();

        let state = module_of(&host, &chapter);

        assert_eq!(state["state"], "idle");
        assert_eq!(state["done"], 0);
        assert_eq!(state["total"], 1);
        assert_eq!(state["note"], "0/1 chapters");
    }

    #[test]
    fn is_doing_while_a_beat_has_no_image() {
        let (host, _, chapter) = chaptered();
        save_halves(&host, &chapter);
        import_file_image(&host, &chapter, 1, &png_file(&host, "a.png")).unwrap();

        let state = module_of(&host, &chapter);

        assert_eq!(state["state"], "doing");
        assert_eq!(state["done"], 0);
    }

    #[test]
    fn is_done_when_every_beat_has_an_image() {
        let (host, _, chapter) = chaptered();
        save_halves(&host, &chapter);
        import_file_image(&host, &chapter, 1, &png_file(&host, "a.png")).unwrap();
        import_file_image(&host, &chapter, 2, &png_file(&host, "b.png")).unwrap();

        let state = module_of(&host, &chapter);

        assert_eq!(state["state"], "done");
        assert_eq!(state["done"], 1);
        assert_eq!(state["note"], "1/1 chapters");
    }

    #[test]
    fn goes_back_to_doing_after_clearing_an_image() {
        let (host, _, chapter) = chaptered();
        save_halves(&host, &chapter);
        import_file_image(&host, &chapter, 1, &png_file(&host, "a.png")).unwrap();
        import_file_image(&host, &chapter, 2, &png_file(&host, "b.png")).unwrap();

        clear_image(&host, &chapter, 2).unwrap();

        assert_eq!(module_of(&host, &chapter)["state"], "doing");
    }

    #[test]
    fn goes_back_to_idle_after_deleting_the_storybook() {
        let (host, _, chapter) = chaptered();
        save_halves(&host, &chapter);

        delete_storybook(&host, chapter.project_id).unwrap();

        assert_eq!(module_of(&host, &chapter)["state"], "idle");
    }
}
