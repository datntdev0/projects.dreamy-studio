use super::*;
use crate::mcp::contract::McpScope;
use crate::mcp::contract::ToolEffect;
use crate::testing::host::CommandHost;
use crate::testing::mcp::HttpReply;
use crate::testing::mcp::HttpRequest;
use crate::testing::mcp::OfflineProvider;
use crate::testing::mcp::RecordingSink;
use crate::testing::mcp::bearer;
use crate::testing::mcp::exchange;
use crate::testing::mcp::grant_for;
use crate::testing::mcp::host_provider;
use crate::testing::mcp::is_reachable;
use crate::testing::mcp::novel_scope;
use crate::testing::mcp::post_json;
use crate::testing::mcp::project_scope;
use crate::testing::mcp::rpc;
use crate::testing::mcp::stops_listening;
use crate::testing::mcp::workspace_scope;
use crate::testing::novels::import_chapters;
use crate::testing::novels::workspace_host;
use crate::testing::scripting::audiobook_script;
use crate::testing::scripting::block_json;
use crate::testing::scripting::chapter_unit;
use crate::testing::scripting::create_script;
use crate::testing::scripting::project_with_chapters;
use crate::testing::scripting::read_script_file;
use std::path::Path;

static BIND_GATE: Mutex<()> = Mutex::new(());

struct Fixture {
    _host: CommandHost,
    grants: McpGrants,
    server: McpServer,
    sink: Arc<RecordingSink>,
    token: String,
}

impl Fixture {
    fn auth(&self) -> String {
        bearer(&self.token)
    }

    fn call(&self, body: &Value) -> HttpReply {
        post_json(&self.server, Some(&self.auth()), body)
    }

    fn call_tool(&self, name: &str, arguments: Value) -> Value {
        let reply = self.call(&rpc(
            1,
            "tools/call",
            json!({ "name": name, "arguments": arguments }),
        ));
        assert_eq!(reply.status, 200);
        reply.json()["result"].clone()
    }
}

fn hold_gate() -> std::sync::MutexGuard<'static, ()> {
    BIND_GATE.lock().unwrap_or_else(|error| error.into_inner())
}

fn offline_server(scope: McpScope) -> Fixture {
    let (host, folder) = workspace_host();
    start(host, &folder, scope, Arc::new(OfflineProvider))
}

fn serving(scope: McpScope) -> Fixture {
    let (host, folder) = workspace_host();
    let provider = host_provider(&host);
    start(host, &folder, scope, provider)
}

fn start(
    host: CommandHost,
    folder: &Path,
    scope: McpScope,
    provider: Arc<dyn SourceProvider>,
) -> Fixture {
    let grants = McpGrants::new();
    let sink = RecordingSink::new();
    let token = grants.issue(grant_for(folder, scope, &sink));
    let server = {
        let _gate = hold_gate();
        McpServer::start(grants.clone(), provider).unwrap()
    };
    Fixture {
        _host: host,
        grants,
        server,
        sink,
        token,
    }
}

fn text_of(result: &Value) -> Value {
    serde_json::from_str(result["content"][0]["text"].as_str().unwrap()).unwrap()
}

mod mcp_http {
    use super::*;

    fn bare(fixture: &Fixture, method: &str, path: &str) -> HttpReply {
        exchange(&fixture.server, &HttpRequest::new(method, path))
    }

    #[test]
    fn serves_a_loopback_endpoint_of_the_mcp_path() {
        let fixture = offline_server(workspace_scope());

        let endpoint = fixture.server.endpoint();

        assert!(endpoint.starts_with("http://127.0.0.1:"));
        assert!(endpoint.ends_with("/mcp"));
    }

    #[test]
    fn answers_404_for_any_other_path() {
        let fixture = offline_server(workspace_scope());

        assert_eq!(bare(&fixture, "POST", "/").status, 404);
        assert_eq!(bare(&fixture, "POST", "/mcp/extra").status, 404);
    }

    #[test]
    fn ignores_the_query_string_of_the_path() {
        let fixture = offline_server(workspace_scope());
        let body = rpc(1, "ping", Value::Null).to_string();
        let auth = fixture.auth();

        let reply = exchange(
            &fixture.server,
            &HttpRequest {
                authorization: Some(&auth),
                body: body.as_bytes(),
                declared_length: None,
                method: "POST",
                path: "/mcp?session=1",
            },
        );

        assert_eq!(reply.status, 200);
    }

    #[test]
    fn answers_405_with_an_allow_header_for_get() {
        let fixture = offline_server(workspace_scope());

        let reply = bare(&fixture, "GET", "/mcp");

        assert_eq!(reply.status, 405);
        assert_eq!(reply.header("Allow"), Some("POST"));
    }

    #[test]
    fn answers_401_without_a_token() {
        let fixture = offline_server(workspace_scope());

        let reply = bare(&fixture, "POST", "/mcp");

        assert_eq!(reply.status, 401);
        assert_eq!(reply.header("WWW-Authenticate"), Some("Bearer"));
    }

    #[test]
    fn answers_401_for_a_token_nobody_issued() {
        let fixture = offline_server(workspace_scope());
        let mut request = HttpRequest::new("POST", "/mcp");
        request.authorization = Some("Bearer not-a-token");

        assert_eq!(exchange(&fixture.server, &request).status, 401);
    }

    #[test]
    fn answers_401_for_a_scheme_other_than_bearer() {
        let fixture = offline_server(workspace_scope());
        let basic = format!("Basic {}", fixture.token);
        let mut request = HttpRequest::new("POST", "/mcp");
        request.authorization = Some(&basic);

        assert_eq!(exchange(&fixture.server, &request).status, 401);
    }

    #[test]
    fn accepts_a_lowercase_bearer_scheme() {
        let fixture = offline_server(workspace_scope());
        let lowercase = format!("bearer {}", fixture.token);

        let reply = post_json(
            &fixture.server,
            Some(&lowercase),
            &rpc(1, "ping", Value::Null),
        );

        assert_eq!(reply.status, 200);
        assert_eq!(reply.json()["result"], json!({}));
    }

    #[test]
    fn answers_401_once_the_token_is_revoked() {
        let fixture = offline_server(workspace_scope());
        let ping = rpc(1, "ping", Value::Null);
        assert_eq!(
            post_json(&fixture.server, Some(&fixture.auth()), &ping).status,
            200
        );

        fixture.grants.revoke(&fixture.token);

        let reply = post_json(&fixture.server, Some(&fixture.auth()), &ping);
        assert_eq!(reply.status, 401);
    }

    #[test]
    fn answers_400_to_a_body_that_is_not_json() {
        let fixture = offline_server(workspace_scope());
        let auth = fixture.auth();

        let reply = exchange(
            &fixture.server,
            &HttpRequest {
                authorization: Some(&auth),
                body: b"{ not json",
                declared_length: None,
                method: "POST",
                path: "/mcp",
            },
        );

        assert_eq!(reply.status, 400);
        let failure = reply.json();
        assert_eq!(failure["error"]["code"], -32700);
        assert_eq!(failure["id"], Value::Null);
    }

    #[test]
    fn answers_202_without_a_body_to_a_notification() {
        let fixture = offline_server(workspace_scope());

        let reply = fixture.call(&json!({
            "jsonrpc": "2.0",
            "method": "notifications/initialized",
        }));

        assert_eq!(reply.status, 202);
        assert!(reply.body.is_empty());
    }

    #[test]
    fn answers_413_to_a_body_declared_over_one_megabyte() {
        let fixture = offline_server(workspace_scope());
        let auth = fixture.auth();

        let reply = exchange(
            &fixture.server,
            &HttpRequest {
                authorization: Some(&auth),
                body: &[],
                declared_length: Some(MAX_BODY_BYTES + 1),
                method: "POST",
                path: "/mcp",
            },
        );

        assert_eq!(reply.status, 413);
    }

    #[test]
    fn answers_json_to_a_valid_request() {
        let fixture = offline_server(workspace_scope());

        let reply = fixture.call(&rpc(
            3,
            "initialize",
            json!({ "protocolVersion": "2025-03-26" }),
        ));

        assert_eq!(reply.status, 200);
        assert_eq!(reply.header("Content-Type"), Some("application/json"));
        assert_eq!(reply.json()["result"]["protocolVersion"], "2025-03-26");
    }
}

mod mcp_calls {
    use super::*;

    #[test]
    fn lists_every_tool_in_a_workspace_scope() {
        let fixture = offline_server(workspace_scope());

        let reply = fixture.call(&rpc(1, "tools/list", Value::Null));

        assert_eq!(
            reply.json()["result"]["tools"].as_array().unwrap().len(),
            14
        );
    }

    #[test]
    fn lists_only_the_novel_tools_in_a_novel_scope() {
        let fixture = offline_server(novel_scope(1));

        let reply = fixture.call(&rpc(1, "tools/list", Value::Null));

        let names: Vec<String> = reply.json()["result"]["tools"]
            .as_array()
            .unwrap()
            .iter()
            .map(|tool| tool["name"].as_str().unwrap().to_string())
            .collect();
        assert_eq!(
            names,
            [
                "read_novel",
                "read_novel_chapter",
                "read_novel_knowledge",
                "search_novel",
                "read_novel_dictionary",
                "scan_novel_terms",
                "diff_novel_dictionary",
            ]
        );
    }

    #[test]
    fn reads_the_guide_of_a_resource_over_http() {
        let fixture = offline_server(workspace_scope());

        let reply = fixture.call(&rpc(
            1,
            "resources/read",
            json!({ "uri": "dreamy://skills/novel" }),
        ));

        let contents = &reply.json()["result"]["contents"];
        assert_eq!(contents[0]["mimeType"], "text/markdown");
    }

    #[test]
    fn reports_an_offline_provider_as_a_tool_error() {
        let fixture = offline_server(workspace_scope());

        let result = fixture.call_tool("read_novel", json!({}));

        assert_eq!(result["isError"], true);
        assert_eq!(result["content"][0]["text"], "provider is offline");
        assert!(fixture.sink.labels().is_empty());
    }

    #[test]
    fn reports_a_workspace_that_is_no_longer_open() {
        let (host, _folder) = workspace_host();
        let provider = host_provider(&host);
        let elsewhere = Path::new("C:/another/workspace");
        let fixture = start(host, elsewhere, workspace_scope(), provider);

        let result = fixture.call_tool("read_novel", json!({}));

        assert_eq!(result["isError"], true);
        assert_eq!(result["content"][0]["text"], "workspace is no longer open");
    }

    #[test]
    fn runs_a_tool_on_the_workspace_and_logs_the_call() {
        let fixture = serving(workspace_scope());
        import_chapters(&fixture._host, &[("One", "alpha")]);

        let result = fixture.call_tool("read_novel", json!({}));

        assert_eq!(result["isError"], false);
        let novels = text_of(&result);
        assert_eq!(novels.as_array().unwrap().len(), 1);
        assert_eq!(fixture.sink.labels(), ["list_novel() → 1 novel"]);
        assert!(fixture.sink.effects().is_empty());
    }

    #[test]
    fn keeps_the_sink_quiet_when_a_tool_fails() {
        let fixture = serving(workspace_scope());

        let result = fixture.call_tool("read_novel", json!({ "novelId": 404 }));

        assert_eq!(result["isError"], true);
        assert_eq!(result["content"][0]["text"], "novel 404 not found");
        assert!(fixture.sink.labels().is_empty());
    }

    #[test]
    fn refuses_a_project_tool_in_a_novel_scope() {
        let fixture = serving(novel_scope(1));

        let result = fixture.call_tool("list_project", json!({}));

        assert_eq!(result["isError"], true);
        assert_eq!(
            result["content"][0]["text"],
            "tool 'list_project' is not available in this scope"
        );
    }

    #[test]
    fn hands_a_scripting_proposal_to_the_sink_only() {
        let (host, folder) = workspace_host();
        let (project_id, chapters) = project_with_chapters(&host, &["One"]);
        let unit = chapter_unit(
            &chapters[0],
            json!([block_json("b1", "narration", "Old", "")]),
        );
        create_script(&host, project_id, audiobook_script(vec![unit]));
        let before = read_script_file(&folder, project_id);
        let provider = host_provider(&host);
        let fixture = start(host, &folder, project_scope(project_id), provider);

        let result = fixture.call_tool(
            "diff_project_scripting",
            json!({
                "projectId": project_id,
                "unitId": chapters[0],
                "summary": "Rewrite",
                "blocks": [{ "type": "narration", "text": "New text" }],
            }),
        );

        assert_eq!(result["isError"], false);
        assert_eq!(text_of(&result)["ok"], true);
        let effects = fixture.sink.effects();
        assert_eq!(effects.len(), 1);
        assert!(
            matches!(&effects[0], ToolEffect::Proposal(proposal) if proposal.kind() == "scripting")
        );
        assert_eq!(read_script_file(&folder, project_id), before);
    }
}

mod mcp_lifecycle {
    use super::*;

    #[test]
    fn stops_accepting_connections_after_stop() {
        let fixture = offline_server(workspace_scope());
        assert!(is_reachable(&fixture.server));
        let _gate = hold_gate();

        fixture.server.stop();

        assert!(stops_listening(&fixture.server.endpoint()));
    }

    #[test]
    fn tolerates_a_second_stop() {
        let fixture = offline_server(workspace_scope());
        let _gate = hold_gate();

        fixture.server.stop();
        fixture.server.stop();

        assert!(stops_listening(&fixture.server.endpoint()));
    }

    #[test]
    fn stops_when_it_is_dropped() {
        let fixture = offline_server(workspace_scope());
        let address = fixture.server.endpoint();
        assert!(is_reachable(&fixture.server));
        let _gate = hold_gate();

        drop(fixture.server);

        assert!(stops_listening(&address));
    }
}
