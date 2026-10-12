use crate::infra::backend::BackendError;
use crate::infra::startup::install::is_installed;
use crate::infra::startup::manifest::ManifestItem;
use crate::testing::files::FileServer;
use crate::testing::files::Route;
use crate::testing::files::config_in;
use crate::testing::files::packed_item;
use crate::testing::files::raw_item;
use crate::testing::files::tar_gz_bytes;
use crate::testing::files::zip_bytes;
use crate::testing::host::CommandHost;
use crate::testing::host::CommandRun;
use crate::testing::host::pause_setup_on;
use crate::testing::host::run_setup_on;
use serde_json::Value;
use serde_json::json;
use std::fs;
use std::sync::Arc;
use std::sync::Mutex;

const PYTHON: &[u8] = b"python archive";
const FFMPEG: &[u8] = b"ffmpeg archive bytes";

fn all_installed(host: &CommandHost, items: &[ManifestItem]) -> bool {
    let config = config_in(host.root());
    items.iter().all(|item| is_installed(item, &config))
}

fn archives_server() -> FileServer {
    FileServer::start(vec![
        Route::ok("/python.bin", PYTHON),
        Route::ok("/ffmpeg.bin", FFMPEG),
    ])
}

fn code_of(run: &CommandRun) -> Value {
    run.result.clone().unwrap_err()["code"].clone()
}

fn item_event(id: &str, group: &str, state: &str, received: usize, total: usize) -> Value {
    json!({
        "kind": "item",
        "item": item_view(id, group, state, received, total),
    })
}

fn item_view(id: &str, group: &str, state: &str, received: usize, total: usize) -> Value {
    json!({
        "id": id,
        "group": group,
        "version": "1.0.0",
        "state": state,
        "received": received,
        "total": total,
    })
}

fn items_for(server: &FileServer) -> Vec<ManifestItem> {
    vec![
        raw_item("python", "runtime", &server.url("/python.bin"), PYTHON),
        raw_item("ffmpeg", "toolbox", &server.url("/ffmpeg.bin"), FFMPEG),
    ]
}

fn kind_of(event: &Value) -> &str {
    event["kind"].as_str().unwrap_or_default()
}

fn stages_of(id: &str, group: &str, size: usize) -> Vec<Value> {
    vec![
        item_event(id, group, "downloading", 0, size),
        item_event(id, group, "verifying", size, size),
        item_event(id, group, "extracting", size, size),
        item_event(id, group, "ready", size, size),
    ]
}

fn without_progress(events: &[Value]) -> Vec<Value> {
    events
        .iter()
        .filter(|event| kind_of(event) != "progress")
        .cloned()
        .collect()
}

mod setup_run {
    use super::*;

    #[test]
    fn installs_every_item_and_streams_the_events_the_frontend_reads() {
        let server = archives_server();
        let items = items_for(&server);
        let host = CommandHost::new(items.clone());

        let run = host.run_setup();

        let mut expected = vec![
            json!({
                "kind": "snapshot",
                "status": "checking",
                "items": [
                    item_view("python", "runtime", "pending", 0, PYTHON.len()),
                    item_view("ffmpeg", "toolbox", "pending", 0, FFMPEG.len()),
                ],
            }),
            json!({ "kind": "phase", "status": "running" }),
        ];
        expected.extend(stages_of("python", "runtime", PYTHON.len()));
        expected.extend(stages_of("ffmpeg", "toolbox", FFMPEG.len()));
        assert_eq!(run.result, Ok(json!({ "result": "ready" })));
        assert_eq!(without_progress(&run.events), expected);
        assert!(run.events.iter().any(|event| {
            kind_of(event) == "progress"
                && event["id"] == "python"
                && event["received"] == event["total"]
        }));
        assert!(all_installed(&host, &items));
    }

    #[test]
    fn skips_the_download_when_everything_is_installed() {
        let server = archives_server();
        let host = CommandHost::new(items_for(&server));
        host.run_setup();

        let run = host.run_setup();

        assert_eq!(run.result, Ok(json!({ "result": "ready" })));
        assert_eq!(
            run.events,
            vec![json!({
                "kind": "snapshot",
                "status": "checking",
                "items": [
                    item_view("python", "runtime", "ready", PYTHON.len(), PYTHON.len()),
                    item_view("ffmpeg", "toolbox", "ready", FFMPEG.len(), FFMPEG.len()),
                ],
            })]
        );
    }

    #[test]
    fn pauses_when_the_frontend_asks_and_finishes_on_the_next_run() {
        let server = archives_server();
        let items = items_for(&server);
        let host = CommandHost::new(items.clone());
        let handle = host.handle();

        let paused = host.run_setup_with(move |_, event| {
            if event["item"]["state"] == "downloading" {
                pause_setup_on(handle.clone());
            }
        });

        assert_eq!(paused.result, Ok(json!({ "result": "paused" })));
        assert!(!all_installed(&host, &items));

        let resumed = host.run_setup();

        assert_eq!(resumed.result, Ok(json!({ "result": "ready" })));
        assert!(all_installed(&host, &items));
    }

    #[test]
    fn refuses_a_second_run_while_one_is_in_progress() {
        let server = archives_server();
        let host = CommandHost::new(items_for(&server));
        let nested = Arc::new(Mutex::new(None));
        let slot = Arc::clone(&nested);

        host.run_setup_with(move |app, event| {
            if kind_of(event) == "snapshot" {
                let run = run_setup_on(app.clone(), Arc::new(|_, _| {}));
                *slot.lock().unwrap() = Some(run);
            }
        });

        let run = nested.lock().unwrap().take().unwrap();
        assert_eq!(code_of(&run), "busy");
    }

    #[test]
    fn reports_a_checksum_failure_and_installs_nothing() {
        let tampered = vec![b'x'; PYTHON.len()];
        let server = FileServer::start(vec![Route::ok("/python.bin", &tampered)]);
        let items = items_for(&server)[..1].to_vec();
        let host = CommandHost::new(items.clone());

        let run = host.run_setup();

        assert_eq!(code_of(&run), "checksum");
        assert_eq!(
            run.events.last(),
            Some(&item_event("python", "runtime", "error", 0, PYTHON.len()))
        );
        assert!(!all_installed(&host, &items));
    }

    #[test]
    fn reports_a_network_failure_when_the_server_refuses() {
        let server = FileServer::start(vec![Route::status("/python.bin", 503)]);
        let host = CommandHost::new(items_for(&server)[..1].to_vec());

        let run = host.run_setup();

        assert_eq!(code_of(&run), "network");
        assert!(
            run.result.unwrap_err()["detail"]
                .as_str()
                .unwrap()
                .contains("503")
        );
    }

    #[test]
    fn falls_back_to_the_next_url_when_the_first_one_fails() {
        let server = archives_server();
        let mut items = items_for(&server)[..1].to_vec();
        items[0].urls.insert(0, server.url("/missing.bin"));
        let host = CommandHost::new(items.clone());

        let run = host.run_setup();

        assert_eq!(run.result, Ok(json!({ "result": "ready" })));
        assert!(all_installed(&host, &items));
    }

    #[test]
    fn extracts_only_the_declared_root_of_a_zip_archive() {
        let archive = zip_bytes(&[
            ("tools/python.exe", b"exe"),
            ("tools/lib/helper.txt", b"helper"),
            ("other/skipped.txt", b"skipped"),
            ("../escape.txt", b"escape"),
        ]);
        let server = FileServer::start(vec![Route::ok("/python.zip", &archive)]);
        let item = packed_item(
            "python",
            "runtime",
            "zip",
            &server.url("/python.zip"),
            &archive,
            "tools",
        );
        let host = CommandHost::new(vec![item.clone()]);

        let run = host.run_setup();

        let config = config_in(host.root());
        let installed = item.install_dir(&config);
        assert_eq!(run.result, Ok(json!({ "result": "ready" })));
        assert_eq!(fs::read(installed.join("python.exe")).unwrap(), b"exe");
        assert_eq!(
            fs::read(installed.join("lib/helper.txt")).unwrap(),
            b"helper"
        );
        assert!(!installed.join("skipped.txt").exists());
        assert!(!host.root().join("runtime/escape.txt").exists());
        assert!(!host.root().join("escape.txt").exists());
    }

    #[test]
    fn ignores_parent_directory_entries_of_a_tar_archive() {
        let archive = tar_gz_bytes(&[
            ("tools/python.exe", b"exe"),
            ("tools/../escape.txt", b"escape"),
        ]);
        let server = FileServer::start(vec![Route::ok("/python.tar.gz", &archive)]);
        let url = server.url("/python.tar.gz");
        let item = packed_item("python", "runtime", "tar.gz", &url, &archive, "tools");
        let host = CommandHost::new(vec![item.clone()]);

        let run = host.run_setup();

        let config = config_in(host.root());
        assert_eq!(run.result, Ok(json!({ "result": "ready" })));
        assert_eq!(
            fs::read(item.install_dir(&config).join("python.exe")).unwrap(),
            b"exe"
        );
        assert!(!host.root().join("runtime/escape.txt").exists());
        assert!(!host.root().join("escape.txt").exists());
    }

    #[test]
    fn fails_cleanly_when_the_archive_has_no_executable() {
        let archive = zip_bytes(&[("tools/readme.txt", b"nothing to run")]);
        let server = FileServer::start(vec![Route::ok("/python.zip", &archive)]);
        let item = packed_item(
            "python",
            "runtime",
            "zip",
            &server.url("/python.zip"),
            &archive,
            "tools",
        );
        let host = CommandHost::new(vec![item.clone()]);

        let run = host.run_setup();

        let config = config_in(host.root());
        let leftovers: Vec<String> = fs::read_dir(host.root().join("runtime"))
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .filter(|name| name != ".downloads")
            .collect();
        assert_eq!(code_of(&run), "extract");
        assert!(!item.install_dir(&config).exists());
        assert!(leftovers.is_empty(), "left behind: {leftovers:?}");
    }
}

mod setup_package_import {
    use super::*;

    #[test]
    fn stages_an_offline_package_so_the_setup_installs_without_the_network() {
        let items = vec![
            raw_item("python", "runtime", "http://127.0.0.1:9/python.bin", PYTHON),
            raw_item("ffmpeg", "toolbox", "http://127.0.0.1:9/ffmpeg.bin", FFMPEG),
        ];
        let host = CommandHost::new(items.clone());
        let package = host.root().join("offline.zip");
        fs::write(
            &package,
            zip_bytes(&[("python.bin", PYTHON), ("bundle/ffmpeg.bin", FFMPEG)]),
        )
        .unwrap();

        let imported = host.invoke("setup_package_import", json!({ "path": package }));
        let run = host.run_setup();

        assert_eq!(imported, Ok(json!(2)));
        assert_eq!(run.result, Ok(json!({ "result": "ready" })));
        assert!(all_installed(&host, &items));
    }

    #[test]
    fn rejects_a_file_that_is_not_a_package() {
        let server = archives_server();
        let host = CommandHost::new(items_for(&server));
        let package = host.root().join("broken.zip");
        fs::write(&package, b"definitely not a zip").unwrap();

        let error = host
            .invoke("setup_package_import", json!({ "path": package }))
            .unwrap_err();

        assert_eq!(error["code"], "extract");
    }

    #[test]
    fn rejects_a_package_that_does_not_exist() {
        let server = archives_server();
        let host = CommandHost::new(items_for(&server));
        let missing = host.root().join("missing.zip");

        let error = host
            .invoke("setup_package_import", json!({ "path": missing }))
            .unwrap_err();

        assert_eq!(error["code"], "io");
    }
}

mod startup_run {
    use super::*;

    fn step(id: &str, state: &str) -> Value {
        json!({ "kind": "step", "id": id, "state": state })
    }

    #[test]
    fn prepares_the_database_and_starts_the_backend() {
        let host = CommandHost::new(Vec::new());

        let run = host.run_startup();

        assert_eq!(run.result, Ok(Value::Null));
        assert_eq!(
            run.events,
            vec![
                step("application", "running"),
                step("application", "done"),
                step("backend", "running"),
                step("backend", "done"),
            ]
        );
        assert!(host.database().is_file());
        assert_eq!(host.backend.starts(), 1);
    }

    #[test]
    fn reports_a_backend_that_does_not_start_and_recovers_on_retry() {
        let host = CommandHost::new(Vec::new());
        host.backend
            .fail_next(BackendError::Timeout("no health answer".to_string()));

        let failed = host.run_startup();

        assert_eq!(
            failed.result,
            Err(json!({
                "step": "backend",
                "code": "backend_timeout",
                "detail": "no health answer",
            }))
        );
        assert_eq!(
            failed.events.last(),
            Some(&json!({
                "kind": "step",
                "id": "backend",
                "state": "error",
                "detail": "no health answer",
            }))
        );

        let retried = host.run_startup();

        assert_eq!(retried.result, Ok(Value::Null));
        assert_eq!(retried.events.last(), Some(&step("backend", "done")));
    }

    #[test]
    fn stops_before_the_backend_when_the_database_is_corrupt() {
        let host = CommandHost::new(Vec::new());
        fs::write(host.database(), b"this is not a sqlite database").unwrap();

        let run = host.run_startup();

        let error = run.result.unwrap_err();
        assert_eq!(error["step"], "application");
        assert_eq!(error["code"], "db_corrupt");
        assert_eq!(run.events.last().unwrap()["state"], "error");
        assert_eq!(host.backend.starts(), 0);
    }
}
