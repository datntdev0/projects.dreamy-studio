use crate::commands::settings::agent_install;
use crate::features::settings::install::InstallProgress;
use crate::infra::startup::install::is_installed;
use crate::infra::startup::manifest::ManifestItem;
use crate::testing::files::FileServer;
use crate::testing::files::Route;
use crate::testing::files::config_in;
use crate::testing::files::raw_item;
use crate::testing::host::CommandHost;
use crate::testing::host::cancel_agent_install_on;
use serde_json::Value;
use serde_json::json;
use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::Mutex;
use tauri::async_runtime::block_on;
use tauri::ipc::Channel;

const CLAUDE: &[u8] = b"claude binary";
const LARGE_CLAUDE_SIZE: usize = 300 * 1024;
const UNAVAILABLE: &str = "This CLI has no download for this platform.";

fn claude_item(server: &FileServer, body: &[u8]) -> ManifestItem {
    let mut item = raw_item("claude", "toolbox", &server.url("/claude.bin"), body);
    item.on_demand = true;
    item
}

fn claude_server(body: &[u8]) -> FileServer {
    FileServer::start(vec![Route::ok("/claude.bin", body)])
}

fn host_with_agents(items: Vec<ManifestItem>) -> CommandHost {
    let host = CommandHost::new(Vec::new());
    host.manage_agents(items);
    host
}

fn host_with_settings() -> CommandHost {
    let host = CommandHost::new(Vec::new());
    host.manage_settings();
    host
}

fn installed_view(size: usize) -> Value {
    json!({
        "state": "installed",
        "version": "1.0.0",
        "receivedBytes": size,
        "totalBytes": size,
        "error": "",
    })
}

fn part_file(host: &CommandHost) -> PathBuf {
    host.root()
        .join("toolbox")
        .join(".downloads")
        .join("claude.bin.part")
}

fn save_general(host: &CommandHost, general: Value) -> Result<Value, Value> {
    host.invoke("settings_general_save", json!({ "general": general }))
}

fn settings_file(host: &CommandHost) -> PathBuf {
    host.root().join("settings.json")
}

fn stored_general(host: &CommandHost) -> Value {
    let text = fs::read_to_string(settings_file(host)).unwrap();
    serde_json::from_str::<Value>(&text).unwrap()["general"].clone()
}

fn large_body() -> Vec<u8> {
    (0..LARGE_CLAUDE_SIZE)
        .map(|index| (index % 251) as u8)
        .collect()
}

mod settings_general_save {
    use super::*;

    #[test]
    fn saves_theme_and_language_to_the_file() {
        let host = host_with_settings();

        let result = save_general(&host, json!({ "theme": "light", "language": "en" }));

        let expected = json!({ "theme": "light", "language": "en" });
        assert_eq!(result, Ok(expected.clone()));
        assert_eq!(stored_general(&host), expected);
    }

    #[test]
    fn replaces_the_previous_general_settings() {
        let host = host_with_settings();
        save_general(&host, json!({ "theme": "light", "language": "en" })).unwrap();

        let result = save_general(&host, json!({ "language": "vi" }));

        assert_eq!(result, Ok(json!({ "language": "vi" })));
        assert_eq!(stored_general(&host), json!({ "language": "vi" }));
    }

    #[test]
    fn clamps_pipeline_limits_above_the_maximum() {
        let host = host_with_settings();

        let result = save_general(
            &host,
            json!({ "pipelines": { "maxPipelines": 99, "maxTasks": 200 } }),
        );

        let expected = json!({ "pipelines": { "maxPipelines": 5, "maxTasks": 10 } });
        assert_eq!(result, Ok(expected.clone()));
        assert_eq!(stored_general(&host), expected);
    }

    #[test]
    fn clamps_pipeline_limits_below_the_minimum() {
        let host = host_with_settings();

        let result = save_general(
            &host,
            json!({ "pipelines": { "maxPipelines": 0, "maxTasks": 0 } }),
        );

        let expected = json!({ "pipelines": { "maxPipelines": 1, "maxTasks": 1 } });
        assert_eq!(result, Ok(expected));
    }

    #[test]
    fn keeps_pipeline_limits_inside_the_range() {
        let host = host_with_settings();

        let result = save_general(
            &host,
            json!({ "pipelines": { "maxPipelines": 3, "maxTasks": 7 } }),
        );

        let expected = json!({ "pipelines": { "maxPipelines": 3, "maxTasks": 7 } });
        assert_eq!(result, Ok(expected));
    }
}

mod settings_get {
    use super::*;

    #[test]
    fn returns_empty_general_settings_on_first_run() {
        let host = host_with_settings();

        let view = host.invoke("settings_get", json!({})).unwrap();

        assert_eq!(view["general"], json!({}));
        assert_eq!(
            view["file"],
            settings_file(&host).to_string_lossy().as_ref()
        );
        assert_eq!(view["dataDir"], host.root().to_string_lossy().as_ref());
        assert_eq!(view["keyStore"]["portable"], false);
    }

    #[test]
    fn returns_the_theme_saved_before() {
        let host = host_with_settings();
        save_general(&host, json!({ "theme": "light", "language": "vi" })).unwrap();

        let view = host.invoke("settings_get", json!({})).unwrap();

        assert_eq!(
            view["general"],
            json!({ "theme": "light", "language": "vi" })
        );
    }

    #[test]
    fn drops_values_of_the_wrong_type_and_keeps_rest() {
        let host = host_with_settings();
        fs::write(
            settings_file(&host),
            r#"{"general":{"theme":"blue","language":"en"}}"#,
        )
        .unwrap();

        let view = host.invoke("settings_get", json!({})).unwrap();

        assert_eq!(view["general"], json!({ "language": "en" }));
    }

    #[test]
    fn sets_a_corrupt_file_aside_and_returns_defaults() {
        let host = host_with_settings();
        fs::write(settings_file(&host), "{ not json").unwrap();

        let view = host.invoke("settings_get", json!({})).unwrap();

        let aside = host.root().join("settings.json.invalid");
        assert_eq!(view["general"], json!({}));
        assert_eq!(fs::read_to_string(aside).unwrap(), "{ not json");
        assert!(!settings_file(&host).exists());
    }

    #[test]
    fn saves_again_after_a_corrupt_file_was_set_aside() {
        let host = host_with_settings();
        fs::write(settings_file(&host), "{ not json").unwrap();
        host.invoke("settings_get", json!({})).unwrap();

        let result = save_general(&host, json!({ "theme": "dark" }));

        assert_eq!(result, Ok(json!({ "theme": "dark" })));
        assert_eq!(stored_general(&host), json!({ "theme": "dark" }));
    }
}

mod agent_install {
    use super::*;

    #[test]
    fn installs_the_cli_and_streams_progress() {
        let server = claude_server(CLAUDE);
        let item = claude_item(&server, CLAUDE);
        let host = host_with_agents(vec![item.clone()]);

        let run = host.run_agent_install("claude");

        let finished = json!({ "receivedBytes": CLAUDE.len(), "totalBytes": CLAUDE.len() });
        assert_eq!(run.result, Ok(installed_view(CLAUDE.len())));
        assert_eq!(run.events.last(), Some(&finished));
        assert!(is_installed(&item, &config_in(host.root())));
        let executable = host.root().join("toolbox/claude/claude.exe");
        assert_eq!(fs::read(executable).unwrap(), CLAUDE);
    }

    #[test]
    fn returns_the_installed_view_without_downloading() {
        let server = claude_server(CLAUDE);
        let host = host_with_agents(vec![claude_item(&server, CLAUDE)]);
        host.run_agent_install("claude");
        drop(server);

        let run = host.run_agent_install("claude");

        assert_eq!(run.result, Ok(installed_view(CLAUDE.len())));
        assert!(run.events.is_empty());
    }

    #[test]
    fn fails_on_a_checksum_mismatch_and_installs_nothing() {
        let tampered = vec![b'x'; CLAUDE.len()];
        let server = claude_server(&tampered);
        let item = claude_item(&server, CLAUDE);
        let host = host_with_agents(vec![item.clone()]);

        let run = host.run_agent_install("claude");

        let detail = run.result.clone().unwrap_err();
        assert!(
            detail
                .as_str()
                .unwrap()
                .starts_with("claude.bin has Sha256")
        );
        assert!(!is_installed(&item, &config_in(host.root())));
        assert!(!part_file(&host).exists());
    }

    #[test]
    fn fails_when_the_server_answers_with_an_error() {
        let server = FileServer::start(vec![Route::status("/claude.bin", 503)]);
        let item = claude_item(&server, CLAUDE);
        let host = host_with_agents(vec![item.clone()]);

        let run = host.run_agent_install("claude");

        let detail = run.result.clone().unwrap_err();
        assert!(detail.as_str().unwrap().ends_with("answered HTTP 503"));
        assert!(!is_installed(&item, &config_in(host.root())));
    }

    #[test]
    fn cancels_midway_and_keeps_the_partial_download() {
        let body = large_body();
        let server = claude_server(&body);
        let host = host_with_agents(vec![claude_item(&server, &body)]);

        let run = host.run_agent_install_with("claude", |app, _| {
            cancel_agent_install_on(app.clone(), "claude");
        });

        let view = run.result.clone().unwrap();
        let received = view["receivedBytes"].as_u64().unwrap();
        assert_eq!(view["state"], "none");
        assert_eq!(view["totalBytes"], body.len());
        assert_eq!(view["error"], "");
        assert!(received > 0 && received < body.len() as u64);
        assert_eq!(fs::metadata(part_file(&host)).unwrap().len(), received);
    }

    #[test]
    fn installs_after_a_cancelled_attempt() {
        let body = large_body();
        let server = claude_server(&body);
        let host = host_with_agents(vec![claude_item(&server, &body)]);
        host.run_agent_install_with("claude", |app, _| {
            cancel_agent_install_on(app.clone(), "claude");
        });

        let run = host.run_agent_install("claude");

        assert_eq!(run.result, Ok(installed_view(body.len())));
        assert!(!part_file(&host).exists());
    }

    #[test]
    fn refuses_a_second_install_of_the_same_cli() {
        let body = large_body();
        let server = claude_server(&body);
        let host = host_with_agents(vec![claude_item(&server, &body)]);
        let nested: Arc<Mutex<Option<Result<Value, String>>>> = Arc::new(Mutex::new(None));
        let slot = Arc::clone(&nested);

        let run = host.run_agent_install_with("claude", move |app, _| {
            let channel: Channel<InstallProgress> = Channel::new(|_| Ok(()));
            let result = block_on(agent_install(app.clone(), "claude".into(), channel));
            *slot.lock().unwrap() = Some(result.map(|view| serde_json::to_value(view).unwrap()));
        });

        let second = nested.lock().unwrap().clone().unwrap();
        assert_eq!(second, Err("claude is already downloading.".to_string()));
        assert_eq!(run.result, Ok(installed_view(body.len())));
    }

    #[test]
    fn rejects_an_unknown_cli() {
        let server = claude_server(CLAUDE);
        let host = host_with_agents(vec![claude_item(&server, CLAUDE)]);

        let run = host.run_agent_install("gemini");

        assert_eq!(run.result, Err(json!(UNAVAILABLE)));
        assert!(run.events.is_empty());
    }

    #[test]
    fn rejects_an_item_that_is_not_on_demand() {
        let server = claude_server(CLAUDE);
        let item = raw_item("claude", "toolbox", &server.url("/claude.bin"), CLAUDE);
        let host = host_with_agents(vec![item]);

        let run = host.run_agent_install("claude");

        assert_eq!(run.result, Err(json!(UNAVAILABLE)));
    }
}

mod agent_get {
    use super::*;

    fn claude_install(host: &CommandHost) -> Value {
        let view = host.invoke("agent_get", json!({})).unwrap();
        let providers = view["providers"].as_array().unwrap();
        let claude = providers.iter().find(|item| item["id"] == "claude");
        claude.unwrap()["install"].clone()
    }

    #[test]
    fn reports_the_install_state_before_and_after() {
        let server = claude_server(CLAUDE);
        let host = host_with_agents(vec![claude_item(&server, CLAUDE)]);
        host.manage_settings();
        let before = claude_install(&host);

        host.run_agent_install("claude");
        let after = claude_install(&host);

        let pending = json!({
            "state": "none",
            "version": "1.0.0",
            "receivedBytes": 0,
            "totalBytes": CLAUDE.len(),
            "error": "",
        });
        assert_eq!(before, pending);
        assert_eq!(after, installed_view(CLAUDE.len()));
    }

    #[test]
    fn marks_a_cli_without_a_download_as_unavailable() {
        let host = host_with_agents(Vec::new());
        host.manage_settings();

        let install = claude_install(&host);

        assert_eq!(install["state"], "error");
        assert_eq!(install["error"], UNAVAILABLE);
    }
}
