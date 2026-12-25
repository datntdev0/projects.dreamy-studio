use crate::features::assistant::models::AssistantAction;
use crate::features::assistant::models::AssistantActionStatus;
use crate::features::assistant::models::AssistantCitation;
use crate::features::assistant::models::AssistantError;
use crate::features::assistant::models::AssistantEvent;
use crate::features::assistant::models::AssistantEventSink;
use crate::features::assistant::models::AssistantMessage;
use crate::features::assistant::models::AssistantResult;
use crate::features::assistant::models::AssistantScope;
use crate::features::assistant::models::AssistantSession;
use crate::features::assistant::models::AssistantSessionSummary;
use crate::features::assistant::models::Role;
use crate::features::assistant::models::ScopeKind;
use crate::features::assistant::models::SessionRecord;
use crate::features::assistant::reply;
use crate::features::assistant::repository::ActionDecision;
use crate::features::assistant::repository::AssistantRepository;
use crate::features::novel::models::NovelSummary;
use crate::features::novel::translation::models::TranslationTarget;
use crate::features::pipeline::agent::AgentClient;
use crate::features::pipeline::agent::ClientError;
use crate::features::pipeline::agent::Extras;
use crate::features::pipeline::agent::Turn;
use crate::features::pipeline::log::RunLog;
use crate::features::pipeline::log::TaskLog;
use crate::features::pipeline::usage::QuotaSnapshot;
use crate::features::settings::agent::spec;
use crate::features::settings::home;
use crate::features::settings::models::Language;
use crate::features::settings::repository::SettingsRepository;
use crate::features::workspace::inspector::WORKSPACE_DB_FILE;
use crate::features::workspace::session::WorkspaceSession;
use crate::infra::storage::database::Database;
use crate::mcp::contract::ActionProposal;
use crate::mcp::contract::CallSink;
use crate::mcp::contract::McpScope;
use crate::mcp::contract::ToolEffect;
use crate::mcp::grants::Grant;
use crate::mcp::grants::McpGrants;
use crate::mcp::sources::NovelSource;
use crate::mcp::sources::ProjectSource;
use crate::mcp::sources::Sources;
use crate::mcp::sources::knowledge_lang;
use crate::mcp::sources::linked_novel;
use crate::shared::text::truncate;
use chrono::Local;
use chrono::Utc;
use serde_json::Value;
use serde_json::json;
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::MutexGuard;
use std::sync::atomic::AtomicBool;
use uuid::Uuid;

const FEATURE: &str = "assistant";
const HISTORY_LIMIT: usize = 10;
const HISTORY_CHARS: usize = 600;
const OPENING_PROMPT: &str = include_str!("prompts/prompt.md");
const DEFAULT_LANGUAGE: &str = "the user's language";
const FOLLOW_UP_PROMPT: &str = include_str!("prompts/follow-up.md");
const TITLE_LIMIT: usize = 48;
const PREVIEW_LIMIT: usize = 120;
const SERVER_DOWN: &str = "assistant server is not running";

pub type McpEndpoint = Arc<Mutex<Option<String>>>;

pub trait AssistantAgent: Send + Sync {
    fn provider(&self) -> Result<String, String>;
    fn start(&self, prompt: String, token: &str) -> Result<Turn, String>;
    fn resume(&self, session: &str, prompt: String, token: &str) -> Result<Turn, String>;
    fn forget(&self, session: &str);
    fn language(&self) -> Option<Language> {
        None
    }
    fn quota(&self) -> Option<QuotaSnapshot> {
        None
    }
}

pub struct CliAssistantAgent {
    client: AgentClient,
    repository: SettingsRepository,
    data_dir: PathBuf,
    logs: Option<PathBuf>,
    endpoint: McpEndpoint,
}

impl CliAssistantAgent {
    pub fn new(
        repository: SettingsRepository,
        logs: Option<PathBuf>,
        endpoint: McpEndpoint,
    ) -> Self {
        let data_dir = repository.data_dir();
        Self {
            client: AgentClient::new(repository.clone(), FEATURE, FEATURE),
            repository,
            data_dir,
            logs,
            endpoint,
        }
    }

    fn extras(&self, token: &str) -> Result<Extras, String> {
        let endpoint = lock(&self.endpoint)
            .clone()
            .ok_or_else(|| SERVER_DOWN.to_string())?;
        let provider = self.provider()?;
        let cli = spec(&provider).ok_or_else(|| format!("unknown CLI {provider}"))?;
        home::provision(cli, &self.data_dir, &endpoint)?;
        Ok(Extras {
            args: home::assistant_args(cli, &self.data_dir),
            env: vec![(home::MCP_TOKEN_ENV.to_string(), token.to_string())],
            images: Vec::new(),
        })
    }

    fn task_log(&self) -> TaskLog {
        match &self.logs {
            Some(root) => RunLog::create(root, Local::now(), FEATURE, 0).task(0, FEATURE),
            None => RunLog::none().task(0, FEATURE),
        }
    }
}

impl AssistantAgent for CliAssistantAgent {
    fn provider(&self) -> Result<String, String> {
        self.client.provider().map_err(client_message)
    }

    fn start(&self, prompt: String, token: &str) -> Result<Turn, String> {
        let extras = self.extras(token)?;
        self.client
            .start_with(
                FEATURE,
                prompt,
                &self.task_log(),
                &ignore_progress,
                &AtomicBool::new(false),
                &extras,
            )
            .map_err(client_message)
    }

    fn resume(&self, session: &str, prompt: String, token: &str) -> Result<Turn, String> {
        let extras = self.extras(token)?;
        self.client
            .resume_with(
                FEATURE,
                session,
                prompt,
                &self.task_log(),
                &ignore_progress,
                &AtomicBool::new(false),
                &extras,
            )
            .map_err(client_message)
    }

    fn forget(&self, session: &str) {
        self.client.forget(session);
    }

    fn language(&self) -> Option<Language> {
        self.repository.load().ok()?.general.language
    }

    fn quota(&self) -> Option<QuotaSnapshot> {
        self.client.quota()
    }
}

#[derive(Clone)]
pub struct AssistantService {
    agent: Arc<dyn AssistantAgent>,
    grants: McpGrants,
    busy: Arc<Mutex<HashSet<String>>>,
    gate: Arc<Mutex<()>>,
}

impl AssistantService {
    pub fn new(agent: Arc<dyn AssistantAgent>, grants: McpGrants) -> Self {
        Self {
            agent,
            grants,
            busy: Arc::new(Mutex::new(HashSet::new())),
            gate: Arc::new(Mutex::new(())),
        }
    }

    pub fn quota(&self) -> Option<QuotaSnapshot> {
        self.agent.quota()
    }

    pub fn open(&self, session: &WorkspaceSession) -> AssistantResult<AssistantWorkspace> {
        match session.current() {
            Some(current) => Ok(self.workspace(PathBuf::from(current.path))),
            None => Err(AssistantError::no_workspace("no workspace is open")),
        }
    }

    pub fn workspace(&self, dir: PathBuf) -> AssistantWorkspace {
        AssistantWorkspace {
            dir,
            service: self.clone(),
        }
    }
}

#[derive(Clone)]
pub struct AssistantWorkspace {
    dir: PathBuf,
    service: AssistantService,
}

impl AssistantWorkspace {
    pub fn list(&self) -> AssistantResult<Vec<AssistantSessionSummary>> {
        let db = self.database()?;
        Ok(AssistantRepository::new(db.connection()).list()?)
    }

    pub fn get(&self, id: &str) -> AssistantResult<AssistantSession> {
        let db = self.database()?;
        let repo = AssistantRepository::new(db.connection());
        let record = find(&repo, id)?;
        Ok(AssistantSession {
            summary: record.summary,
            messages: repo.messages(id)?,
        })
    }

    pub fn create(
        &self,
        scope: AssistantScope,
        novels: &dyn NovelSource,
        projects: &dyn ProjectSource,
    ) -> AssistantResult<AssistantSession> {
        let scope = checked_scope(scope, novels, projects)?;
        let now = now();
        let record = SessionRecord {
            summary: AssistantSessionSummary {
                id: Uuid::new_v4().to_string(),
                title: String::new(),
                scope,
                created_at: now.clone(),
                updated_at: now,
                message_count: 0,
                preview: String::new(),
            },
            provider: None,
            cli_session: None,
        };
        let _gate = lock(&self.service.gate);
        let db = self.database()?;
        AssistantRepository::new(db.connection()).insert_session(&record)?;
        Ok(AssistantSession {
            summary: record.summary,
            messages: Vec::new(),
        })
    }

    pub fn delete(&self, id: &str) -> AssistantResult<()> {
        let _guard = self.claim(id)?;
        let _gate = lock(&self.service.gate);
        let db = self.database()?;
        let repo = AssistantRepository::new(db.connection());
        let record = find(&repo, id)?;
        repo.delete(id)?;
        if let Some(cli_session) = &record.cli_session {
            let current = self.service.agent.provider().ok();
            if current.is_some() && current == record.provider {
                self.service.agent.forget(cli_session);
            }
        }
        Ok(())
    }

    pub fn send(
        &self,
        session_id: &str,
        text: &str,
        sink: Arc<dyn AssistantEventSink>,
        sources: &Sources,
    ) -> AssistantResult<AssistantSession> {
        let text = text.trim();
        if text.is_empty() {
            return Err(AssistantError::invalid("message is empty"));
        }
        let _guard = self.claim(session_id)?;
        let user = new_message(Role::User, text, Vec::new(), Vec::new());
        self.converse(session_id, user, sink, sources)
    }

    pub fn accept_action(
        &self,
        session_id: &str,
        action_id: &str,
        sources: &Sources,
    ) -> AssistantResult<AssistantSession> {
        let decision = ActionDecision {
            status: AssistantActionStatus::Accepted,
            note: None,
            answer_message_id: None,
        };
        self.decide(session_id, action_id, &decision, Some(sources))?;
        self.get(session_id)
    }

    pub fn reject_action(
        &self,
        session_id: &str,
        action_id: &str,
        note: &str,
        sink: Arc<dyn AssistantEventSink>,
        sources: &Sources,
    ) -> AssistantResult<AssistantSession> {
        let note = note.trim();
        if note.is_empty() {
            self.decide(session_id, action_id, &rejection(None, None), None)?;
            return self.get(session_id);
        }
        let _guard = self.claim(session_id)?;
        let mut user = new_message(Role::User, "", Vec::new(), Vec::new());
        let decision = rejection(Some(note), Some(&user.id));
        let action = self.decide(session_id, action_id, &decision, None)?;
        user.text = answer_text(&action.proposal, note);
        user.action_id = Some(action.id);
        let reply = self.converse(session_id, user, sink, sources);
        if reply.is_err() {
            self.detach_answer(action_id);
        }
        reply
    }

    fn decide(
        &self,
        session_id: &str,
        action_id: &str,
        decision: &ActionDecision<'_>,
        apply: Option<&Sources>,
    ) -> AssistantResult<AssistantAction> {
        let _gate = lock(&self.service.gate);
        let db = self.database()?;
        let repo = AssistantRepository::new(db.connection());
        let action = pending_action(&repo, session_id, action_id)?;
        if let Some(sources) = apply {
            apply_action(&action, sources)?;
        }
        repo.decide(action_id, decision, &now())?;
        Ok(action)
    }

    fn detach_answer(&self, action_id: &str) {
        let _gate = lock(&self.service.gate);
        if let Ok(db) = self.database() {
            let _ = AssistantRepository::new(db.connection()).clear_answer(action_id);
        }
    }

    fn converse(
        &self,
        session_id: &str,
        user: AssistantMessage,
        sink: Arc<dyn AssistantEventSink>,
        sources: &Sources,
    ) -> AssistantResult<AssistantSession> {
        let record = self.load(session_id)?;
        let history = self.history(session_id)?;
        self.append(session_id, &user)?;
        let exchange = self.exchange(&record, &history, &user.text, sink, sources);
        match exchange {
            Ok(done) => self.finish(record, user, done),
            Err(error) => {
                self.discard(&user.id);
                Err(error)
            }
        }
    }

    fn exchange(
        &self,
        record: &SessionRecord,
        history: &[AssistantMessage],
        text: &str,
        sink: Arc<dyn AssistantEventSink>,
        sources: &Sources,
    ) -> AssistantResult<Exchange> {
        let agent = &self.service.agent;
        let provider = agent.provider().map_err(AssistantError::agent)?;
        let collector = Arc::new(Collector {
            labels: Mutex::new(Vec::new()),
            proposals: Mutex::new(Vec::new()),
            sink,
        });
        let token = self.service.grants.issue(Grant {
            workspace: self.dir.to_string_lossy().into_owned(),
            scope: McpScope::from(&record.summary.scope),
            sink: collector.clone(),
        });
        let resumable = match (&record.cli_session, &record.provider) {
            (Some(session), Some(owner)) if *owner == provider => Some(session),
            _ => None,
        };
        let language = agent.language().map_or(DEFAULT_LANGUAGE, Language::name);
        let turn = match resumable {
            Some(session) => agent.resume(session, follow_up_prompt(language, text), &token),
            None => {
                let start = history.len().saturating_sub(HISTORY_LIMIT);
                let novels = sources.novels.list().unwrap_or_default();
                let scope = &record.summary.scope;
                let linked = linked_novel(&McpScope::from(scope), sources.projects.as_ref())
                    .map_err(AssistantError::not_found)?;
                let lang = text_lang(scope, sources.projects.as_ref());
                let context = scope_json(scope, linked, lang);
                let opening = opening_prompt(language, &context, &history[start..], &novels, text);
                agent.start(opening, &token)
            }
        };
        self.service.grants.revoke(&token);
        let turn = turn.map_err(AssistantError::agent)?;
        let (answer, citations) = reply::parse(&turn.text);
        Ok(Exchange {
            provider,
            session: turn.session,
            text: answer,
            citations: reply::verify(citations, sources.novels.as_ref()),
            activities: collector.labels(),
            proposals: collector.proposals(),
        })
    }

    fn finish(
        &self,
        mut record: SessionRecord,
        user: AssistantMessage,
        done: Exchange,
    ) -> AssistantResult<AssistantSession> {
        let assistant = new_message(Role::Assistant, &done.text, done.activities, done.citations);
        let actions: Vec<AssistantAction> =
            done.proposals.into_iter().map(pending_action_of).collect();
        let id = record.summary.id.clone();
        let _gate = lock(&self.service.gate);
        let db = self.database()?;
        let transaction = db.connection().unchecked_transaction()?;
        let repo = AssistantRepository::new(&transaction);
        repo.append(&id, &assistant)?;
        repo.insert_actions(&id, &assistant.id, &actions)?;
        let messages = repo.messages(&id)?;
        if record.summary.title.is_empty() && !user.is_hidden() {
            record.summary.title = clip(&user.text, TITLE_LIMIT);
        }
        record.provider = Some(done.provider);
        record.cli_session = Some(done.session);
        record.summary.message_count = messages
            .iter()
            .filter(|message| !message.is_hidden())
            .count() as i64;
        record.summary.preview = clip(&assistant.text, PREVIEW_LIMIT);
        record.summary.updated_at = now();
        repo.update_session(&record)?;
        transaction.commit()?;
        Ok(AssistantSession {
            summary: record.summary,
            messages,
        })
    }

    fn load(&self, id: &str) -> AssistantResult<SessionRecord> {
        let db = self.database()?;
        find(&AssistantRepository::new(db.connection()), id)
    }

    fn history(&self, id: &str) -> AssistantResult<Vec<AssistantMessage>> {
        let db = self.database()?;
        Ok(AssistantRepository::new(db.connection()).messages(id)?)
    }

    fn append(&self, session_id: &str, message: &AssistantMessage) -> AssistantResult<()> {
        let _gate = lock(&self.service.gate);
        let db = self.database()?;
        AssistantRepository::new(db.connection()).append(session_id, message)?;
        Ok(())
    }

    fn discard(&self, message_id: &str) {
        let _gate = lock(&self.service.gate);
        if let Ok(db) = self.database() {
            let _ = AssistantRepository::new(db.connection()).remove_message(message_id);
        }
    }

    fn claim(&self, id: &str) -> AssistantResult<BusyGuard> {
        let mut busy = lock(&self.service.busy);
        if !busy.insert(id.to_string()) {
            return Err(AssistantError::busy("the session is already answering"));
        }
        Ok(BusyGuard {
            busy: self.service.busy.clone(),
            id: id.to_string(),
        })
    }

    fn database(&self) -> AssistantResult<Database> {
        Database::open_read_write(&self.dir.join(WORKSPACE_DB_FILE))
            .map_err(|error| AssistantError::storage(error.to_string()))
    }
}

struct Exchange {
    provider: String,
    session: String,
    text: String,
    citations: Vec<AssistantCitation>,
    activities: Vec<String>,
    proposals: Vec<ActionProposal>,
}

struct BusyGuard {
    busy: Arc<Mutex<HashSet<String>>>,
    id: String,
}

impl Drop for BusyGuard {
    fn drop(&mut self) {
        lock(&self.busy).remove(&self.id);
    }
}

struct Collector {
    labels: Mutex<Vec<String>>,
    proposals: Mutex<Vec<ActionProposal>>,
    sink: Arc<dyn AssistantEventSink>,
}

impl Collector {
    fn labels(&self) -> Vec<String> {
        lock(&self.labels).clone()
    }

    fn proposals(&self) -> Vec<ActionProposal> {
        lock(&self.proposals).clone()
    }
}

impl CallSink for Collector {
    fn record(&self, label: String) {
        lock(&self.labels).push(label.clone());
        self.sink.emit(AssistantEvent::Activity { label });
    }

    fn effect(&self, effect: ToolEffect) {
        match effect {
            ToolEffect::Proposal(proposal) => upsert_proposal(&mut lock(&self.proposals), proposal),
        }
    }
}

fn upsert_proposal(proposals: &mut Vec<ActionProposal>, proposal: ActionProposal) {
    match proposals.iter_mut().find(|current| {
        current.kind() == proposal.kind() && current.target_id() == proposal.target_id()
    }) {
        Some(current) => *current = proposal,
        None => proposals.push(proposal),
    }
}

fn pending_action_of(proposal: ActionProposal) -> AssistantAction {
    AssistantAction {
        id: Uuid::new_v4().to_string(),
        proposal,
        status: AssistantActionStatus::Pending,
        note: None,
        created_at: now(),
    }
}

fn pending_action(
    repo: &AssistantRepository<'_>,
    session_id: &str,
    action_id: &str,
) -> AssistantResult<AssistantAction> {
    find(repo, session_id)?;
    let action = repo
        .action(session_id, action_id)?
        .ok_or_else(|| AssistantError::not_found(format!("action {action_id} not found")))?;
    if action.status != AssistantActionStatus::Pending {
        return Err(AssistantError::invalid(format!(
            "action {action_id} is already answered"
        )));
    }
    Ok(action)
}

fn apply_action(action: &AssistantAction, sources: &Sources) -> AssistantResult<()> {
    match &action.proposal {
        ActionProposal::Scripting(proposal) => {
            if proposal.incoming.is_empty() {
                return Err(AssistantError::invalid(format!(
                    "action {} has no blocks to apply",
                    action.id
                )));
            }
            sources
                .details
                .unit_apply(
                    proposal.project_id,
                    &proposal.unit_id,
                    proposal.incoming.clone(),
                )
                .map_err(AssistantError::storage)?;
        }
        ActionProposal::Lookbook(proposal) => sources
            .details
            .lookbook_apply(proposal.project_id, &proposal.entry_id, &proposal.incoming)
            .map_err(AssistantError::storage)?,
        ActionProposal::Storybook(proposal) => sources
            .details
            .storybook_apply(
                proposal.project_id,
                &proposal.unit_id,
                proposal.incoming.clone(),
            )
            .map_err(AssistantError::storage)?,
        ActionProposal::Dictionary(proposal) => {
            let target = TranslationTarget::parse(&proposal.lang).ok_or_else(|| {
                AssistantError::invalid(format!("unsupported language '{}'", proposal.lang))
            })?;
            sources
                .translation
                .dictionary_apply(proposal.novel_id, target, proposal.incoming.clone())
                .map_err(AssistantError::storage)?;
        }
    }
    Ok(())
}

fn rejection<'a>(note: Option<&'a str>, answer_message_id: Option<&'a str>) -> ActionDecision<'a> {
    ActionDecision {
        status: AssistantActionStatus::Rejected,
        note,
        answer_message_id,
    }
}

fn answer_text(proposal: &ActionProposal, note: &str) -> String {
    let attribute = match proposal {
        ActionProposal::Scripting(_) => "unit",
        ActionProposal::Lookbook(_) => "entry",
        ActionProposal::Storybook(_) => "storybook",
        ActionProposal::Dictionary(_) => "dictionary",
    };
    let target = proposal.target_id();
    format!("<action-answer {attribute}=\"{target}\" decision=\"reject\">{note}</action-answer>")
}

fn checked_scope(
    scope: AssistantScope,
    novels: &dyn NovelSource,
    projects: &dyn ProjectSource,
) -> AssistantResult<AssistantScope> {
    match scope.kind {
        ScopeKind::Workspace => Ok(AssistantScope::workspace()),
        ScopeKind::Novel => {
            let id = scope
                .novel_id
                .ok_or_else(|| AssistantError::invalid("a novel scope needs a novelId"))?;
            let known = novels.list().map_err(AssistantError::storage)?;
            if known.iter().any(|novel| novel.id == id) {
                Ok(AssistantScope::novel(id))
            } else {
                Err(AssistantError::invalid(format!("novel {id} not found")))
            }
        }
        ScopeKind::Project => {
            let id = scope
                .project_id
                .ok_or_else(|| AssistantError::invalid("a project scope needs a projectId"))?;
            match projects.get(id).map_err(AssistantError::storage)? {
                Some(_) => Ok(AssistantScope::project(id)),
                None => Err(AssistantError::invalid(format!("project {id} not found"))),
            }
        }
    }
}

fn find(repo: &AssistantRepository<'_>, id: &str) -> AssistantResult<SessionRecord> {
    repo.find(id)?
        .ok_or_else(|| AssistantError::not_found(format!("session {id} not found")))
}

fn new_message(
    role: Role,
    text: &str,
    activities: Vec<String>,
    citations: Vec<AssistantCitation>,
) -> AssistantMessage {
    AssistantMessage {
        id: Uuid::new_v4().to_string(),
        role,
        text: text.to_string(),
        created_at: now(),
        activities,
        citations,
        action_id: None,
        actions: Vec::new(),
    }
}

fn clip(text: &str, limit: usize) -> String {
    let line = text
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or("");
    if line.chars().count() <= limit {
        return line.to_string();
    }
    let head: String = line.chars().take(limit - 1).collect();
    format!("{}…", head.trim_end())
}

fn now() -> String {
    Utc::now().to_rfc3339()
}

fn ignore_progress(_percent: u8) {}

fn client_message(error: ClientError) -> String {
    match error {
        ClientError::Cancelled => "the assistant run was cancelled".to_string(),
        ClientError::Failed(message) => message,
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|error| error.into_inner())
}

fn opening_prompt(
    language: &str,
    scope: &Value,
    history: &[AssistantMessage],
    novels: &[NovelSummary],
    text: &str,
) -> String {
    OPENING_PROMPT
        .replace("{{language}}", language)
        .replace("{{scope}}", &scope.to_string())
        .replace("{{novels}}", &novels_json(novels).to_string())
        .replace("{{history}}", &history_json(history).to_string())
        .replace("{{question}}", text.trim())
}

fn follow_up_prompt(language: &str, text: &str) -> String {
    FOLLOW_UP_PROMPT
        .replace("{{language}}", language)
        .replace("{{question}}", text.trim())
}

fn text_lang(scope: &AssistantScope, projects: &dyn ProjectSource) -> Option<&'static str> {
    if scope.kind != ScopeKind::Project {
        return None;
    }
    let project = projects.get(scope.project_id?).ok().flatten()?;
    project.novel_id.map(|_| knowledge_lang(&project))
}

fn scope_json(
    scope: &AssistantScope,
    linked_novel: Option<i64>,
    text_lang: Option<&'static str>,
) -> Value {
    json!({
        "kind": scope.kind.as_str(),
        "novelId": scope.novel_id,
        "projectId": scope.project_id,
        "linkedNovelId": linked_novel,
        "textLang": text_lang,
    })
}

fn novels_json(novels: &[NovelSummary]) -> Value {
    novels
        .iter()
        .map(|novel| {
            json!({
                "novelId": novel.id,
                "name": novel.display_name(),
                "chapters": novel.chapter_count,
            })
        })
        .collect()
}

fn history_json(history: &[AssistantMessage]) -> Value {
    history
        .iter()
        .map(|message| {
            json!({
                "role": message.role.as_str(),
                "text": truncate(message.text.trim(), HISTORY_CHARS),
            })
        })
        .collect()
}
