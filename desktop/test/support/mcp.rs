use serde_json::Value;
use serde_json::json;
use std::io::Read;
use std::io::Write;
use std::net::TcpStream;
use std::path::Path;
use std::sync::Arc;
use std::sync::Mutex;
use std::time::Duration;
use std::time::Instant;
use tauri::Manager;
use tauri::test::MockRuntime;

use crate::features::novel::knowledge::service::KnowledgeService;
use crate::features::novel::service::NovelService;
use crate::features::novel::translation::service::TranslationService;
use crate::features::project::service::ProjectService;
use crate::features::workspace::sessions::WorkspaceSessions;
use crate::mcp::contract::CallSink;
use crate::mcp::contract::McpScope;
use crate::mcp::contract::McpScopeKind;
use crate::mcp::contract::SourceProvider;
use crate::mcp::contract::ToolEffect;
use crate::mcp::grants::Grant;
use crate::mcp::provider::AppSourceProvider;
use crate::mcp::provider::SourceServices;
use crate::mcp::provider::build_sources;
use crate::mcp::server::McpServer;
use crate::mcp::sources::Sources;
use crate::mcp::sources::linked_novel;
use crate::mcp::tools;
use crate::mcp::tools::ToolContext;
use crate::mcp::tools::ToolOutput;
use crate::testing::host::CALLER_LABEL;
use crate::testing::host::CommandHost;

const BODY_SEPARATOR: &str = "\r\n\r\n";
const CLOSE_POLL: Duration = Duration::from_millis(20);
const CLOSE_TIMEOUT: Duration = Duration::from_secs(3);

pub struct HttpReply {
    pub body: String,
    pub headers: Vec<(String, String)>,
    pub status: u16,
}

impl HttpReply {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(key, _)| key.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
    }

    pub fn json(&self) -> Value {
        serde_json::from_str(&self.body).unwrap()
    }
}

pub struct HttpRequest<'a> {
    pub authorization: Option<&'a str>,
    pub body: &'a [u8],
    pub declared_length: Option<usize>,
    pub method: &'a str,
    pub path: &'a str,
}

impl<'a> HttpRequest<'a> {
    pub fn new(method: &'a str, path: &'a str) -> Self {
        Self {
            authorization: None,
            body: &[],
            declared_length: None,
            method,
            path,
        }
    }
}

#[derive(Default)]
pub struct RecordingSink {
    effects: Mutex<Vec<ToolEffect>>,
    labels: Mutex<Vec<String>>,
}

impl RecordingSink {
    pub fn new() -> Arc<Self> {
        Arc::new(Self::default())
    }

    pub fn effects(&self) -> Vec<ToolEffect> {
        self.effects.lock().unwrap().clone()
    }

    pub fn labels(&self) -> Vec<String> {
        self.labels.lock().unwrap().clone()
    }
}

impl CallSink for RecordingSink {
    fn record(&self, label: String) {
        self.labels.lock().unwrap().push(label);
    }

    fn effect(&self, effect: ToolEffect) {
        self.effects.lock().unwrap().push(effect);
    }
}

pub struct OfflineProvider;

impl SourceProvider for OfflineProvider {
    fn open(&self, _grant: &Grant) -> Result<Sources, String> {
        Err("provider is offline".to_string())
    }
}

pub fn bearer(token: &str) -> String {
    format!("Bearer {token}")
}

pub fn exchange(server: &McpServer, request: &HttpRequest) -> HttpReply {
    let mut stream = TcpStream::connect(port_of(server)).unwrap();
    let length = request.declared_length.unwrap_or(request.body.len());
    let mut head = format!(
        "{} {} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\nContent-Length: {length}\r\n",
        request.method, request.path
    );
    if let Some(authorization) = request.authorization {
        head.push_str(&format!("Authorization: {authorization}\r\n"));
    }
    head.push_str("\r\n");
    stream.write_all(head.as_bytes()).unwrap();
    stream.write_all(request.body).unwrap();
    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).unwrap();
    parse_reply(&String::from_utf8_lossy(&raw))
}

pub fn grant_for(folder: &Path, scope: McpScope, sink: &Arc<RecordingSink>) -> Grant {
    Grant {
        workspace: folder.to_string_lossy().into_owned(),
        scope,
        sink: sink.clone(),
    }
}

pub fn host_provider(host: &CommandHost) -> Arc<dyn SourceProvider> {
    Arc::new(AppSourceProvider::<MockRuntime>(host.handle()))
}

pub fn is_reachable(server: &McpServer) -> bool {
    TcpStream::connect(port_of(server)).is_ok()
}

pub fn stops_listening(endpoint: &str) -> bool {
    let address = address_of(endpoint);
    let deadline = Instant::now() + CLOSE_TIMEOUT;
    while Instant::now() < deadline {
        if TcpStream::connect(&address).is_err() {
            return true;
        }
        std::thread::sleep(CLOSE_POLL);
    }
    false
}

pub fn novel_scope(novel_id: i64) -> McpScope {
    McpScope {
        kind: McpScopeKind::Novel,
        novel_id: Some(novel_id),
        project_id: None,
    }
}

pub fn post_json(server: &McpServer, authorization: Option<&str>, body: &Value) -> HttpReply {
    let bytes = body.to_string();
    exchange(
        server,
        &HttpRequest {
            authorization,
            body: bytes.as_bytes(),
            declared_length: None,
            method: "POST",
            path: "/mcp",
        },
    )
}

pub fn project_scope(project_id: i64) -> McpScope {
    McpScope {
        kind: McpScopeKind::Project,
        novel_id: None,
        project_id: Some(project_id),
    }
}

pub fn rpc(id: i64, method: &str, params: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params })
}

pub fn run_tool(
    host: &CommandHost,
    scope: &McpScope,
    name: &str,
    args: Value,
) -> Result<ToolOutput, String> {
    let sources = sources_of(host);
    let ctx = ToolContext {
        scope,
        linked_novel: linked_novel(scope, sources.projects.as_ref())?,
    };
    tools::call(name, &args, &ctx, &sources)
}

pub fn run_tool_json(host: &CommandHost, scope: &McpScope, name: &str, args: Value) -> Value {
    let output = run_tool(host, scope, name, args).unwrap();
    serde_json::from_str(&output.text).unwrap()
}

pub fn sources_of(host: &CommandHost) -> Sources {
    let handle = host.handle();
    let novels = handle.state::<NovelService>();
    let knowledge = handle.state::<KnowledgeService>();
    let translation = handle.state::<TranslationService>();
    let projects = handle.state::<ProjectService>();
    let session = handle.state::<WorkspaceSessions>().of(CALLER_LABEL);
    let services = SourceServices {
        novels: &novels,
        knowledge: &knowledge,
        translation: &translation,
        projects: &projects,
    };
    build_sources(&services, &session).unwrap()
}

pub fn workspace_scope() -> McpScope {
    McpScope {
        kind: McpScopeKind::Workspace,
        novel_id: None,
        project_id: None,
    }
}

fn parse_reply(raw: &str) -> HttpReply {
    let (head, body) = raw.split_once(BODY_SEPARATOR).unwrap_or((raw, ""));
    let mut lines = head.lines();
    let status = lines
        .next()
        .and_then(|line| line.split_whitespace().nth(1))
        .and_then(|code| code.parse().ok())
        .unwrap();
    let headers = lines
        .filter_map(|line| line.split_once(':'))
        .map(|(name, value)| (name.trim().to_string(), value.trim().to_string()))
        .collect();
    HttpReply {
        body: body.to_string(),
        headers,
        status,
    }
}

fn address_of(endpoint: &str) -> String {
    endpoint
        .trim_start_matches("http://")
        .trim_end_matches("/mcp")
        .to_string()
}

fn port_of(server: &McpServer) -> String {
    address_of(&server.endpoint())
}
