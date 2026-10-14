use super::*;
use crate::testing::mcp::rpc;
use std::sync::Mutex;

const RESOURCE_URI: &str = "dreamy://skills/novel";

struct FakeCaller {
    calls: Mutex<Vec<(String, Value)>>,
    outcome: Result<String, String>,
}

impl FakeCaller {
    fn answering(text: &str) -> Self {
        Self {
            calls: Mutex::new(Vec::new()),
            outcome: Ok(text.to_string()),
        }
    }

    fn failing(text: &str) -> Self {
        Self {
            calls: Mutex::new(Vec::new()),
            outcome: Err(text.to_string()),
        }
    }

    fn recorded(&self) -> Vec<(String, Value)> {
        self.calls.lock().unwrap().clone()
    }
}

impl McpCaller for FakeCaller {
    fn tools(&self) -> Value {
        json!([{ "name": "read_novel" }])
    }

    fn call(&self, name: &str, args: &Value) -> Result<String, String> {
        self.calls
            .lock()
            .unwrap()
            .push((name.to_string(), args.clone()));
        self.outcome.clone()
    }

    fn resources(&self) -> Value {
        json!([{ "uri": RESOURCE_URI }])
    }

    fn read_resource(&self, uri: &str) -> Option<Value> {
        (uri == RESOURCE_URI).then(|| json!([{ "uri": uri, "text": "guide" }]))
    }
}

fn answer(body: Value) -> Value {
    handle(&body, &FakeCaller::answering("ok")).unwrap()
}

fn error_code(response: &Value) -> i64 {
    response["error"]["code"].as_i64().unwrap()
}

mod mcp_envelope {
    use super::*;

    #[test]
    fn rejects_an_empty_batch() {
        let response = answer(json!([]));

        assert_eq!(error_code(&response), INVALID_REQUEST);
        assert_eq!(response["id"], Value::Null);
    }

    #[test]
    fn rejects_a_message_that_is_not_an_object() {
        let response = answer(json!("ping"));

        assert_eq!(error_code(&response), INVALID_REQUEST);
        assert_eq!(response["id"], Value::Null);
    }

    #[test]
    fn answers_nothing_to_a_notification() {
        let notification = json!({ "jsonrpc": "2.0", "method": "notifications/initialized" });

        assert!(handle(&notification, &FakeCaller::answering("ok")).is_none());
    }

    #[test]
    fn stays_silent_on_an_unknown_notification() {
        let notification = json!({ "jsonrpc": "2.0", "method": "bogus/method" });

        assert!(handle(&notification, &FakeCaller::answering("ok")).is_none());
    }

    #[test]
    fn rejects_an_id_that_is_not_a_string_or_a_number() {
        for id in [json!(true), json!({}), json!([1])] {
            let response = answer(json!({ "jsonrpc": "2.0", "id": id, "method": "ping" }));

            assert_eq!(error_code(&response), INVALID_REQUEST);
            assert_eq!(response["id"], Value::Null);
        }
    }

    #[test]
    fn rejects_a_wrong_protocol_marker_and_keeps_the_id() {
        for body in [
            json!({ "jsonrpc": "1.0", "id": 5, "method": "ping" }),
            json!({ "id": 5, "method": "ping" }),
        ] {
            let response = answer(body);

            assert_eq!(error_code(&response), INVALID_REQUEST);
            assert_eq!(response["id"], 5);
        }
    }

    #[test]
    fn rejects_a_method_that_is_not_a_string() {
        for body in [
            json!({ "jsonrpc": "2.0", "id": 1, "method": 7 }),
            json!({ "jsonrpc": "2.0", "id": 1 }),
        ] {
            let response = answer(body);

            assert_eq!(error_code(&response), INVALID_REQUEST);
            assert_eq!(response["id"], 1);
        }
    }

    #[test]
    fn echoes_a_string_id_and_a_number_id() {
        let text = answer(json!({ "jsonrpc": "2.0", "id": "abc", "method": "ping" }));
        let number = answer(rpc(9, "ping", Value::Null));

        assert_eq!(text["id"], "abc");
        assert_eq!(number["id"], 9);
        assert_eq!(number["jsonrpc"], "2.0");
    }

    #[test]
    fn rejects_an_unknown_method() {
        let response = answer(rpc(1, "tools/destroy", Value::Null));

        assert_eq!(error_code(&response), METHOD_NOT_FOUND);
        assert_eq!(
            response["error"]["message"],
            "method not found: tools/destroy"
        );
    }

    #[test]
    fn answers_a_batch_in_order_without_the_notifications() {
        let batch = json!([
            rpc(1, "ping", Value::Null),
            { "jsonrpc": "2.0", "method": "notifications/initialized" },
            rpc(2, "tools/list", Value::Null),
        ]);

        let response = answer(batch);

        let ids: Vec<&Value> = response
            .as_array()
            .unwrap()
            .iter()
            .map(|item| &item["id"])
            .collect();
        assert_eq!(ids, [&json!(1), &json!(2)]);
    }

    #[test]
    fn answers_nothing_to_a_batch_of_notifications() {
        let batch = json!([
            { "jsonrpc": "2.0", "method": "notifications/initialized" },
            { "jsonrpc": "2.0", "method": "notifications/cancelled" },
        ]);

        assert!(handle(&batch, &FakeCaller::answering("ok")).is_none());
    }
}

mod mcp_initialize {
    use super::*;

    fn negotiated(params: Value) -> Value {
        answer(rpc(1, "initialize", params))["result"].clone()
    }

    #[test]
    fn echoes_every_supported_protocol_version() {
        for version in SUPPORTED_VERSIONS {
            let result = negotiated(json!({ "protocolVersion": version }));

            assert_eq!(result["protocolVersion"], version);
        }
    }

    #[test]
    fn falls_back_to_the_latest_version() {
        for params in [
            json!({ "protocolVersion": "1999-01-01" }),
            json!({ "protocolVersion": 3 }),
            json!({}),
            Value::Null,
        ] {
            let result = negotiated(params);

            assert_eq!(result["protocolVersion"], LATEST_VERSION);
        }
    }

    #[test]
    fn describes_the_server_and_its_capabilities() {
        let result = negotiated(json!({ "protocolVersion": LATEST_VERSION }));

        assert_eq!(
            result["capabilities"],
            json!({ "tools": {}, "resources": {} })
        );
        assert_eq!(result["serverInfo"]["name"], "dreamy-studio");
        assert_eq!(result["serverInfo"]["version"], env!("CARGO_PKG_VERSION"));
    }

    #[test]
    fn answers_a_ping_with_an_empty_result() {
        let response = answer(rpc(4, "ping", Value::Null));

        assert_eq!(response["result"], json!({}));
    }
}

mod mcp_tools {
    use super::*;

    fn call_with(caller: &FakeCaller, params: Value) -> Value {
        handle(&rpc(1, "tools/call", params), caller).unwrap()
    }

    #[test]
    fn lists_the_tools_of_the_caller() {
        let response = answer(rpc(1, "tools/list", Value::Null));

        assert_eq!(
            response["result"]["tools"],
            json!([{ "name": "read_novel" }])
        );
    }

    #[test]
    fn returns_the_text_of_a_successful_call() {
        let caller = FakeCaller::answering("42 chapters");

        let response = call_with(
            &caller,
            json!({ "name": "read_novel", "arguments": { "novelId": 1 } }),
        );

        assert_eq!(
            response["result"],
            json!({ "content": [{ "type": "text", "text": "42 chapters" }], "isError": false })
        );
        assert_eq!(
            caller.recorded(),
            [("read_novel".to_string(), json!({ "novelId": 1 }))]
        );
    }

    #[test]
    fn reports_a_tool_failure_as_a_result() {
        let caller = FakeCaller::failing("novel 9 not found");

        let response = call_with(&caller, json!({ "name": "read_novel" }));

        assert!(response.get("error").is_none());
        assert_eq!(response["result"]["isError"], true);
        assert_eq!(
            response["result"]["content"][0]["text"],
            "novel 9 not found"
        );
    }

    #[test]
    fn passes_empty_arguments_when_none_are_sent() {
        for params in [
            json!({ "name": "list_project" }),
            json!({ "name": "list_project", "arguments": null }),
        ] {
            let caller = FakeCaller::answering("ok");

            call_with(&caller, params);

            assert_eq!(caller.recorded()[0].1, json!({}));
        }
    }

    #[test]
    fn rejects_arguments_that_are_not_an_object() {
        let caller = FakeCaller::answering("ok");

        let response = call_with(&caller, json!({ "name": "read_novel", "arguments": [1] }));

        assert_eq!(error_code(&response), INVALID_PARAMS);
        assert!(caller.recorded().is_empty());
    }

    #[test]
    fn rejects_a_call_without_a_string_name() {
        for params in [json!({}), json!({ "name": 3 }), Value::Null] {
            let caller = FakeCaller::answering("ok");

            let response = call_with(&caller, params);

            assert_eq!(error_code(&response), INVALID_PARAMS);
            assert!(caller.recorded().is_empty());
        }
    }
}

mod mcp_resources {
    use super::*;

    #[test]
    fn lists_the_resources_of_the_caller() {
        let response = answer(rpc(1, "resources/list", Value::Null));

        assert_eq!(
            response["result"]["resources"],
            json!([{ "uri": RESOURCE_URI }])
        );
    }

    #[test]
    fn reads_a_known_resource() {
        let response = answer(rpc(1, "resources/read", json!({ "uri": RESOURCE_URI })));

        assert_eq!(
            response["result"]["contents"],
            json!([{ "uri": RESOURCE_URI, "text": "guide" }])
        );
    }

    #[test]
    fn reports_an_unknown_resource() {
        let response = answer(rpc(
            1,
            "resources/read",
            json!({ "uri": "dreamy://nothing" }),
        ));

        assert_eq!(error_code(&response), RESOURCE_NOT_FOUND);
        assert_eq!(
            response["error"]["message"],
            "resource not found: dreamy://nothing"
        );
    }

    #[test]
    fn rejects_a_read_without_a_uri() {
        for params in [json!({}), json!({ "uri": 4 }), Value::Null] {
            let response = answer(rpc(1, "resources/read", params));

            assert_eq!(error_code(&response), INVALID_PARAMS);
        }
    }
}
