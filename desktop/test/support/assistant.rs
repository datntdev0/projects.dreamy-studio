use serde_json::Value;
use serde_json::json;
use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::MutexGuard;
use std::sync::mpsc::Receiver;
use std::sync::mpsc::Sender;
use std::sync::mpsc::channel;
use std::thread::JoinHandle;
use std::thread::spawn;
use tauri::Manager;
use tauri::async_runtime::block_on;
use tauri::test::MockRuntime;

use crate::commands::_scope::WorkspaceScope;
use crate::commands::assistant::assistant_action_reject;
use crate::commands::assistant::assistant_message_send;
use crate::features::assistant::models::AssistantEvent;
use crate::features::assistant::service::AssistantAgent;
use crate::features::assistant::service::AssistantService;
use crate::features::pipeline::agent::Turn;
use crate::features::preproduction::lookbook::diff::LookbookDiff;
use crate::features::preproduction::lookbook::diff::LookbookIncoming;
use crate::features::preproduction::lookbook::diff::LookbookNewEntry;
use crate::features::preproduction::lookbook::diff::LookbookProposal;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::preproduction::scripting::diff::ScriptingProposal;
use crate::features::preproduction::scripting::diff::scripting_diff;
use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::mcp::contract::ActionProposal;
use crate::mcp::contract::ToolEffect;
use crate::mcp::grants::McpGrants;
use crate::testing::host::CALLER_LABEL;
use crate::testing::host::CommandHost;
use crate::testing::host::CommandRun;
use crate::testing::host::finish;
use crate::testing::host::recording_channel;
use crate::testing::novels::workspace_host;

const DEFAULT_PROVIDER: &str = "claude";
const PAUSE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(10);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CallKind {
    Resume,
    Start,
}

#[derive(Debug, Clone)]
pub struct Call {
    pub kind: CallKind,
    pub prompt: String,
    pub session: Option<String>,
    pub token: String,
    pub token_valid: bool,
}

#[derive(Debug, Clone, Default)]
pub struct Reply {
    pub labels: Vec<String>,
    pub proposals: Vec<ActionProposal>,
    pub session: Option<String>,
    pub text: String,
}

impl Reply {
    pub fn labels(mut self, labels: &[&str]) -> Self {
        self.labels = labels.iter().map(|label| (*label).to_string()).collect();
        self
    }

    pub fn proposal(mut self, proposal: ActionProposal) -> Self {
        self.proposals.push(proposal);
        self
    }

    pub fn session(mut self, session: &str) -> Self {
        self.session = Some(session.to_string());
        self
    }

    pub fn text(text: &str) -> Self {
        Self {
            text: text.to_string(),
            ..Self::default()
        }
    }
}

pub struct PauseHandle {
    pub entered: Receiver<()>,
    release: Sender<()>,
}

impl PauseHandle {
    pub fn release(&self) {
        self.release.send(()).unwrap();
    }

    pub fn wait_until_entered(&self) {
        self.entered.recv_timeout(PAUSE_TIMEOUT).unwrap();
    }
}

struct Pause {
    entered: Sender<()>,
    release: Receiver<()>,
}

struct State {
    calls: Vec<Call>,
    forgotten: Vec<String>,
    issued: usize,
    pause: Option<Pause>,
    provider: Result<String, String>,
    replies: VecDeque<Result<Reply, String>>,
}

pub struct ScriptedAssistantAgent {
    grants: McpGrants,
    state: Mutex<State>,
}

impl ScriptedAssistantAgent {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            grants: McpGrants::new(),
            state: Mutex::new(State {
                calls: Vec::new(),
                forgotten: Vec::new(),
                issued: 0,
                pause: None,
                provider: Ok(DEFAULT_PROVIDER.to_string()),
                replies: VecDeque::new(),
            }),
        })
    }

    pub fn calls(&self) -> Vec<Call> {
        self.lock().calls.clone()
    }

    pub fn fail_next(&self, message: &str) {
        self.lock().replies.push_back(Err(message.to_string()));
    }

    pub fn fail_provider(&self, message: &str) {
        self.lock().provider = Err(message.to_string());
    }

    pub fn forgotten(&self) -> Vec<String> {
        self.lock().forgotten.clone()
    }

    pub fn grants(&self) -> McpGrants {
        self.grants.clone()
    }

    pub fn pause(&self) -> PauseHandle {
        let (entered_sender, entered) = channel();
        let (release_sender, release) = channel();
        self.lock().pause = Some(Pause {
            entered: entered_sender,
            release,
        });
        PauseHandle {
            entered,
            release: release_sender,
        }
    }

    pub fn push(&self, reply: Reply) {
        self.lock().replies.push_back(Ok(reply));
    }

    pub fn set_provider(&self, provider: &str) {
        self.lock().provider = Ok(provider.to_string());
    }

    fn answer(
        &self,
        kind: CallKind,
        session: Option<&str>,
        prompt: String,
        token: &str,
    ) -> Result<Turn, String> {
        let grant = self.grants.get(token);
        let (reply, pause, number) = {
            let mut state = self.lock();
            state.issued += 1;
            state.calls.push(Call {
                kind,
                prompt,
                session: session.map(str::to_string),
                token: token.to_string(),
                token_valid: grant.is_some(),
            });
            let reply = state
                .replies
                .pop_front()
                .unwrap_or_else(|| Ok(Reply::text("ok")));
            (reply, state.pause.take(), state.issued)
        };
        if let Some(pause) = pause {
            let _ = pause.entered.send(());
            let _ = pause.release.recv_timeout(PAUSE_TIMEOUT);
        }
        let reply = reply?;
        if let Some(grant) = grant {
            for label in &reply.labels {
                grant.sink.record(label.clone());
            }
            for proposal in &reply.proposals {
                grant.sink.effect(ToolEffect::Proposal(proposal.clone()));
            }
        }
        Ok(Turn {
            text: reply.text,
            session: reply.session.unwrap_or_else(|| format!("cli-{number}")),
        })
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|error| error.into_inner())
    }
}

impl AssistantAgent for ScriptedAssistantAgent {
    fn provider(&self) -> Result<String, String> {
        self.lock().provider.clone()
    }

    fn start(&self, prompt: String, token: &str) -> Result<Turn, String> {
        self.answer(CallKind::Start, None, prompt, token)
    }

    fn resume(&self, session: &str, prompt: String, token: &str) -> Result<Turn, String> {
        self.answer(CallKind::Resume, Some(session), prompt, token)
    }

    fn forget(&self, session: &str) {
        self.lock().forgotten.push(session.to_string());
    }
}

pub fn action_of(session: &Value, index: usize) -> Value {
    last_assistant_message(session)["actions"][index].clone()
}

pub fn assistant_host() -> (CommandHost, Arc<ScriptedAssistantAgent>, PathBuf) {
    let (host, folder) = workspace_host();
    let agent = ScriptedAssistantAgent::new();
    manage_assistant(&host, &agent);
    (host, agent, folder)
}

pub fn last_assistant_message(session: &Value) -> Value {
    session["messages"]
        .as_array()
        .unwrap()
        .iter()
        .rev()
        .find(|message| message["role"] == "assistant")
        .cloned()
        .unwrap_or(Value::Null)
}

pub fn lookbook_proposal(
    project_id: i64,
    entry_id: &str,
    name: &str,
    summary: &str,
) -> ActionProposal {
    let entry = LookbookNewEntry {
        kind: LookbookKind::Character,
        name: name.to_string(),
        kb_id: None,
    };
    let incoming = LookbookIncoming {
        entry: Some(entry),
        description: Some(format!("{name} rides at dawn")),
        ..LookbookIncoming::default()
    };
    lookbook_proposal_with(project_id, entry_id, name, summary, incoming)
}

pub fn lookbook_proposal_with(
    project_id: i64,
    entry_id: &str,
    name: &str,
    summary: &str,
    incoming: LookbookIncoming,
) -> ActionProposal {
    ActionProposal::Lookbook(LookbookProposal {
        project_id,
        entry_id: entry_id.to_string(),
        entry_kind: LookbookKind::Character,
        entry_name: name.to_string(),
        summary: summary.to_string(),
        diff: LookbookDiff::default(),
        incoming,
    })
}

pub fn manage_assistant(host: &CommandHost, agent: &Arc<ScriptedAssistantAgent>) {
    host.handle()
        .manage(AssistantService::new(agent.clone(), agent.grants()));
}

pub fn messages_of(session: &Value) -> Vec<Value> {
    session["messages"].as_array().unwrap().clone()
}

pub fn new_session(host: &CommandHost, scope: Value) -> String {
    let created = host
        .invoke("assistant_session_create", json!({ "scope": scope }))
        .unwrap();
    created["id"].as_str().unwrap().to_string()
}

pub fn run_assistant_reject(
    host: &CommandHost,
    session_id: &str,
    action_id: &str,
    note: &str,
) -> CommandRun {
    let app = host.handle();
    let events = Arc::new(Mutex::new(Vec::new()));
    let channel = recording_channel::<AssistantEvent>(&app, &events, Arc::new(|_, _| {}));
    let result = block_on(assistant_action_reject::<MockRuntime>(
        WorkspaceScope::of_window(&app, CALLER_LABEL),
        session_id.to_string(),
        action_id.to_string(),
        note.to_string(),
        channel,
    ));
    finish(events, result)
}

pub fn run_assistant_send(host: &CommandHost, session_id: &str, text: &str) -> CommandRun {
    send_on(host.handle(), session_id.to_string(), text.to_string())
}

pub fn scripting_proposal(
    project_id: i64,
    unit_id: &str,
    summary: &str,
    incoming: Vec<ScriptBlock>,
) -> ActionProposal {
    ActionProposal::Scripting(ScriptingProposal {
        project_id,
        unit_id: unit_id.to_string(),
        unit: "scene".to_string(),
        unit_no: 1,
        unit_title: "Opening".to_string(),
        summary: summary.to_string(),
        cast: Vec::new(),
        diff: scripting_diff(&[], &incoming),
        incoming,
    })
}

pub fn send_ok(host: &CommandHost, session_id: &str, text: &str) -> Value {
    run_assistant_send(host, session_id, text).result.unwrap()
}

pub fn spawn_assistant_send(
    host: &CommandHost,
    session_id: &str,
    text: &str,
) -> JoinHandle<CommandRun> {
    let app = host.handle();
    let session_id = session_id.to_string();
    let text = text.to_string();
    spawn(move || send_on(app, session_id, text))
}

pub fn workspace_scope() -> Value {
    json!({ "kind": "workspace" })
}

fn send_on(app: tauri::AppHandle<MockRuntime>, session_id: String, text: String) -> CommandRun {
    let events = Arc::new(Mutex::new(Vec::new()));
    let channel = recording_channel::<AssistantEvent>(&app, &events, Arc::new(|_, _| {}));
    let result = block_on(assistant_message_send::<MockRuntime>(
        WorkspaceScope::of_window(&app, CALLER_LABEL),
        session_id,
        text,
        channel,
    ));
    finish(events, result)
}
