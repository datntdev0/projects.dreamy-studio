use crate::features::library::images::IMAGE_MAX_BYTES;
use crate::testing::host::CommandHost;
use crate::testing::library::png_bytes;
use crate::testing::library::upload_image;
use crate::testing::library::upload_input;
use crate::testing::library::write_asset;
use crate::testing::library::write_sparse_asset;
use crate::testing::lookbook::book_json;
use crate::testing::lookbook::entry_json;
use crate::testing::lookbook::get_book;
use crate::testing::lookbook::import_file;
use crate::testing::lookbook::import_library;
use crate::testing::lookbook::lookbook_dir;
use crate::testing::lookbook::lookbook_project;
use crate::testing::lookbook::read_book_file;
use crate::testing::lookbook::save_book;
use crate::testing::lookbook::stored_images;
use crate::testing::lookbook::variant_json;
use crate::testing::novels::code_of;
use crate::testing::novels::workspace_host;
use crate::testing::scripting::module_state;
use serde_json::Value;
use serde_json::json;
use std::fs;

const BASE: &str = "base";
const ENTRY: &str = "lb-hero";
const MAX_ENTRIES: usize = 2000;
const MAX_GROUPS: usize = 500;
const MAX_VARIANTS: usize = 50;
const MAX_VERSIONS: usize = 200;
const OUTFIT: &str = "v-1";

fn character(id: &str, variants: Vec<Value>) -> Value {
    entry_json(id, "character", variants)
}

fn hero_with(variants: Vec<Value>) -> Value {
    book_json(vec![character(ENTRY, variants)])
}

fn numbered_entries(count: usize) -> Vec<Value> {
    (0..count)
        .map(|index| character(&format!("e{index}"), vec![]))
        .collect()
}

fn numbered_groups(count: usize) -> Vec<Value> {
    (0..count)
        .map(|index| json!({ "id": format!("g{index}"), "kind": "character", "name": "Group" }))
        .collect()
}

fn numbered_variants(count: usize) -> Vec<Value> {
    (0..count)
        .map(|index| variant_json(&format!("v{index}"), index == 0, 0))
        .collect()
}

mod lookbook_book {
    use super::*;

    #[test]
    fn returns_nothing_before_the_first_save() {
        let (host, folder) = workspace_host();
        let project = lookbook_project(&host);

        let book = get_book(&host, project);

        assert!(book.is_null());
        assert!(!lookbook_dir(&folder, project).exists());
    }

    #[test]
    fn stores_the_book_and_reads_it_back() {
        let (host, folder) = workspace_host();
        let project = lookbook_project(&host);
        let book = hero_with(vec![variant_json(BASE, true, 2)]);

        save_book(&host, project, book).unwrap();

        let read = get_book(&host, project);
        assert_eq!(read["entries"][0]["id"], ENTRY);
        assert_eq!(read["entries"][0]["variants"][0]["versions"][1]["no"], 2);
        assert!(read.get("format").is_none());
        let file = read_book_file(&folder, project);
        assert_eq!(file["format"], "dreamy-lookbook");
        assert_eq!(file["version"], 1);
    }

    #[test]
    fn overwrites_the_whole_book_on_every_save() {
        let (host, folder) = workspace_host();
        let project = lookbook_project(&host);
        save_book(&host, project, hero_with(vec![variant_json(BASE, true, 0)])).unwrap();

        save_book(&host, project, book_json(vec![])).unwrap();

        assert_eq!(get_book(&host, project)["entries"], json!([]));
        assert_eq!(read_book_file(&folder, project)["entries"], json!([]));
    }

    #[test]
    fn accepts_a_book_exactly_at_every_limit() {
        let (host, _) = workspace_host();
        let project = lookbook_project(&host);
        let mut crowded = book_json(numbered_entries(MAX_ENTRIES));
        crowded["groups"] = json!(numbered_groups(MAX_GROUPS));
        let full = hero_with(numbered_variants(MAX_VARIANTS));
        let versioned = hero_with(vec![variant_json(BASE, true, MAX_VERSIONS)]);

        for book in [crowded, full, versioned] {
            assert!(save_book(&host, project, book).is_ok());
        }
    }

    #[test]
    fn rejects_a_book_over_any_limit() {
        let (host, _) = workspace_host();
        let project = lookbook_project(&host);
        let mut too_many_groups = book_json(vec![]);
        too_many_groups["groups"] = json!(numbered_groups(MAX_GROUPS + 1));
        let books = [
            book_json(numbered_entries(MAX_ENTRIES + 1)),
            too_many_groups,
            hero_with(numbered_variants(MAX_VARIANTS + 1)),
            hero_with(vec![variant_json(BASE, true, MAX_VERSIONS + 1)]),
        ];

        for book in books {
            let result = save_book(&host, project, book);

            assert_eq!(code_of(result), "invalid_input");
        }
        assert!(get_book(&host, project).is_null());
    }

    #[test]
    fn rejects_duplicate_ids_and_keeps_the_stored_book() {
        let (host, _) = workspace_host();
        let project = lookbook_project(&host);
        save_book(&host, project, hero_with(vec![variant_json(BASE, true, 0)])).unwrap();
        let mut duplicate_groups = book_json(vec![]);
        duplicate_groups["groups"] =
            json!([numbered_groups(1)[0].clone(), numbered_groups(1)[0].clone()]);
        let books = [
            book_json(vec![character("a", vec![]), character("a", vec![])]),
            hero_with(vec![
                variant_json("x", true, 0),
                variant_json("x", false, 0),
            ]),
            duplicate_groups,
        ];

        for book in books {
            let result = save_book(&host, project, book);

            assert_eq!(code_of(result), "invalid_input");
        }
        assert_eq!(get_book(&host, project)["entries"][0]["id"], ENTRY);
    }

    #[test]
    fn rejects_an_unsafe_entry_id() {
        let (host, folder) = workspace_host();
        let project = lookbook_project(&host);

        let result = save_book(&host, project, book_json(vec![character("../up", vec![])]));

        assert_eq!(code_of(result), "invalid_input");
        assert!(!lookbook_dir(&folder, project).exists());
    }

    #[test]
    fn fails_for_an_unknown_project() {
        let (host, _) = workspace_host();

        let got = host.invoke("lookbook_get", json!({ "projectId": 999 }));
        let saved = save_book(&host, 999, book_json(vec![]));

        assert_eq!(code_of(got), "not_found");
        assert_eq!(code_of(saved), "not_found");
    }

    #[test]
    fn fails_without_an_open_workspace() {
        let host = CommandHost::new(Vec::new());
        host.manage_novel_services();

        let got = host.invoke("lookbook_get", json!({ "projectId": 1 }));
        let saved = save_book(&host, 1, book_json(vec![]));

        assert_eq!(code_of(got), "no_workspace");
        assert_eq!(code_of(saved), "no_workspace");
    }
}

mod lookbook_progress {
    use super::*;

    #[test]
    fn is_idle_without_a_book_or_variants() {
        let (host, _) = workspace_host();
        let project = lookbook_project(&host);

        let blank = module_state(&host, project, "lookbook");
        save_book(&host, project, book_json(vec![character(ENTRY, vec![])])).unwrap();
        let empty = module_state(&host, project, "lookbook");

        for state in [blank, empty] {
            assert_eq!(state["state"], "idle");
            assert_eq!(state["total"], 0);
        }
    }

    #[test]
    fn stays_idle_until_a_variant_has_an_image() {
        let (host, _) = workspace_host();
        let project = lookbook_project(&host);
        let variants = vec![variant_json(BASE, true, 0), variant_json(OUTFIT, false, 0)];
        save_book(&host, project, hero_with(variants)).unwrap();

        let state = module_state(&host, project, "lookbook");

        assert_eq!(state["state"], "idle");
        assert_eq!(state["done"], 0);
        assert_eq!(state["total"], 2);
    }

    #[test]
    fn is_doing_while_some_variants_have_no_image() {
        let (host, _) = workspace_host();
        let project = lookbook_project(&host);
        let variants = vec![variant_json(BASE, true, 3), variant_json(OUTFIT, false, 0)];
        save_book(&host, project, hero_with(variants)).unwrap();

        let state = module_state(&host, project, "lookbook");

        assert_eq!(state["state"], "doing");
        assert_eq!(state["done"], 1);
        assert_eq!(state["total"], 2);
        assert_eq!(state["note"], "1/2 variants");
    }

    #[test]
    fn is_done_when_every_variant_has_an_image() {
        let (host, _) = workspace_host();
        let project = lookbook_project(&host);
        let variants = vec![variant_json(BASE, true, 1), variant_json(OUTFIT, false, 1)];
        save_book(&host, project, hero_with(variants)).unwrap();

        let state = module_state(&host, project, "lookbook");

        assert_eq!(state["state"], "done");
        assert_eq!(state["done"], 2);
    }
}

mod lookbook_import {
    use super::*;

    const IDS: (&str, &str) = (ENTRY, BASE);

    #[test]
    fn copies_a_file_under_the_variant_folder() {
        let (host, folder) = workspace_host();
        let project = lookbook_project(&host);
        let source = write_asset(&host, "Face.PNG", &png_bytes(4, 3));

        let image = import_file(&host, project, IDS, &source).unwrap();

        assert_eq!(image["source"], "uploaded");
        let stored = stored_images(&folder, project, IDS);
        assert_eq!(stored.len(), 1);
        assert_eq!(stored[0].extension().unwrap(), "png");
        assert_eq!(fs::read(&stored[0]).unwrap(), png_bytes(4, 3));
        let name = stored[0]
            .file_name()
            .unwrap()
            .to_string_lossy()
            .into_owned();
        assert!(image["path"].as_str().unwrap().ends_with(&name));
        assert!(image["at"].as_str().unwrap().ends_with('Z'));
        assert!(source.exists());
    }

    #[test]
    fn leaves_the_stored_book_untouched() {
        let (host, folder) = workspace_host();
        let project = lookbook_project(&host);
        let source = write_asset(&host, "face.png", &png_bytes(4, 3));

        import_file(&host, project, IDS, &source).unwrap();

        assert!(get_book(&host, project).is_null());
        assert!(
            !lookbook_dir(&folder, project)
                .join("lookbook.json")
                .exists()
        );
    }

    #[test]
    fn imports_a_library_image_as_a_library_source() {
        let (host, folder) = workspace_host();
        let project = lookbook_project(&host);
        let uploaded = upload_image(&host, "cover.png", upload_input(None, &[])).unwrap();

        let image = import_library(&host, project, IDS, uploaded["id"].as_i64().unwrap()).unwrap();

        assert_eq!(image["source"], "library");
        assert_eq!(stored_images(&folder, project, IDS).len(), 1);
    }

    #[test]
    fn rejects_an_unknown_library_image() {
        let (host, folder) = workspace_host();
        let project = lookbook_project(&host);

        let result = import_library(&host, project, IDS, 404);

        assert_eq!(code_of(result), "invalid_input");
        assert!(stored_images(&folder, project, IDS).is_empty());
    }

    #[test]
    fn rejects_a_file_that_is_not_an_image_type() {
        let (host, folder) = workspace_host();
        let project = lookbook_project(&host);
        let text = write_asset(&host, "notes.txt", b"hello");
        let bare = write_asset(&host, "noext", &png_bytes(4, 3));

        for source in [text, bare] {
            let result = import_file(&host, project, IDS, &source);

            assert_eq!(code_of(result), "invalid_input");
        }
        assert!(stored_images(&folder, project, IDS).is_empty());
    }

    #[test]
    fn rejects_bytes_that_do_not_match_the_extension() {
        let (host, folder) = workspace_host();
        let project = lookbook_project(&host);
        let fake = write_asset(&host, "fake.png", b"not an image at all");

        let result = import_file(&host, project, IDS, &fake);

        assert_eq!(code_of(result), "invalid_input");
        assert!(stored_images(&folder, project, IDS).is_empty());
    }

    #[test]
    fn rejects_an_image_over_the_size_limit() {
        let (host, folder) = workspace_host();
        let project = lookbook_project(&host);
        let huge = write_sparse_asset(&host, "huge.png", IMAGE_MAX_BYTES as u64 + 1);

        let result = import_file(&host, project, IDS, &huge);

        assert_eq!(code_of(result), "invalid_input");
        assert!(stored_images(&folder, project, IDS).is_empty());
    }

    #[test]
    fn fails_with_io_when_the_file_is_missing() {
        let (host, folder) = workspace_host();
        let project = lookbook_project(&host);
        let missing = host.root().join("assets").join("gone.png");

        let result = import_file(&host, project, IDS, &missing);

        assert_eq!(code_of(result), "io");
        assert!(stored_images(&folder, project, IDS).is_empty());
    }

    #[test]
    fn rejects_unsafe_entry_and_variant_ids() {
        let (host, folder) = workspace_host();
        let project = lookbook_project(&host);
        let source = write_asset(&host, "face.png", &png_bytes(4, 3));

        for ids in [("../up", BASE), (ENTRY, "a/b"), ("", BASE), (ENTRY, "")] {
            let result = import_file(&host, project, ids, &source);

            assert_eq!(code_of(result), "invalid_input");
        }
        assert!(!lookbook_dir(&folder, project).join("images").exists());
    }

    #[test]
    fn fails_for_an_unknown_project() {
        let (host, _) = workspace_host();
        let source = write_asset(&host, "face.png", &png_bytes(4, 3));

        let result = import_file(&host, 999, IDS, &source);

        assert_eq!(code_of(result), "not_found");
    }
}
