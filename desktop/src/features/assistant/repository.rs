use crate::features::assistant::models::AssistantAction;
use crate::features::assistant::models::AssistantActionStatus;
use crate::features::assistant::models::AssistantCitation;
use crate::features::assistant::models::AssistantMessage;
use crate::features::assistant::models::AssistantScope;
use crate::features::assistant::models::AssistantSessionSummary;
use crate::features::assistant::models::Role;
use crate::features::assistant::models::ScopeKind;
use crate::features::assistant::models::SessionRecord;
use crate::features::preproduction::scripting::diff::ScriptingDiff;
use crate::features::preproduction::scripting::diff::ScriptingProposal;
use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::mcp::contract::ActionProposal;
use crate::mcp::contract::DICTIONARY_KIND;
use crate::mcp::contract::LOOKBOOK_KIND;
use crate::mcp::contract::STORYBOOK_KIND;
use rusqlite::Connection;
use rusqlite::OptionalExtension;
use rusqlite::Row;
use rusqlite::params;
use rusqlite::types::Type;
use serde::Deserialize;
use serde::Serialize;
use serde::de::DeserializeOwned;
use std::collections::HashMap;

const MESSAGE_COLUMNS: &str = "m.id, m.role, m.text, m.created_at, m.activities, m.citations, a.id";

const ACTION_COLUMNS: &str =
    "id, message_id, kind, project_id, unit_id, status, note, proposal, created_at";

const SESSION_COLUMNS: &str = "id, title, scope_kind, novel_id, project_id, message_count, \
     preview, created_at, updated_at";

pub struct ActionDecision<'a> {
    pub status: AssistantActionStatus,
    pub note: Option<&'a str>,
    pub answer_message_id: Option<&'a str>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredProposal {
    unit: String,
    unit_no: i64,
    unit_title: String,
    summary: String,
    cast: Vec<CastMember>,
    diff: ScriptingDiff,
    #[serde(default)]
    incoming: Vec<ScriptBlock>,
}

pub struct AssistantRepository<'a> {
    conn: &'a Connection,
}

impl<'a> AssistantRepository<'a> {
    pub fn new(conn: &'a Connection) -> Self {
        Self { conn }
    }

    pub fn insert_session(&self, record: &SessionRecord) -> rusqlite::Result<()> {
        let summary = &record.summary;
        self.conn.execute(
            "INSERT INTO ws_assistant_sessions \
             (id, title, scope_kind, novel_id, project_id, provider, cli_session, message_count, \
              preview, created_at, updated_at) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            params![
                summary.id,
                summary.title,
                summary.scope.kind.as_str(),
                summary.scope.novel_id,
                summary.scope.project_id,
                record.provider,
                record.cli_session,
                summary.message_count,
                summary.preview,
                summary.created_at,
                summary.updated_at
            ],
        )?;
        Ok(())
    }

    pub fn update_session(&self, record: &SessionRecord) -> rusqlite::Result<()> {
        let summary = &record.summary;
        self.conn.execute(
            "UPDATE ws_assistant_sessions \
             SET title = ?2, scope_kind = ?3, novel_id = ?4, project_id = ?5, provider = ?6, \
                 cli_session = ?7, message_count = ?8, preview = ?9, updated_at = ?10 \
             WHERE id = ?1",
            params![
                summary.id,
                summary.title,
                summary.scope.kind.as_str(),
                summary.scope.novel_id,
                summary.scope.project_id,
                record.provider,
                record.cli_session,
                summary.message_count,
                summary.preview,
                summary.updated_at
            ],
        )?;
        Ok(())
    }

    pub fn list(&self) -> rusqlite::Result<Vec<AssistantSessionSummary>> {
        let mut statement = self.conn.prepare(&format!(
            "SELECT {SESSION_COLUMNS} FROM ws_assistant_sessions \
             WHERE message_count > 0 ORDER BY updated_at DESC, created_at DESC, id"
        ))?;
        let rows = statement.query_map([], row_to_summary)?;
        rows.collect()
    }

    pub fn find(&self, id: &str) -> rusqlite::Result<Option<SessionRecord>> {
        self.conn
            .query_row(
                &format!(
                    "SELECT {SESSION_COLUMNS}, provider, cli_session \
                     FROM ws_assistant_sessions WHERE id = ?1"
                ),
                params![id],
                |row| {
                    Ok(SessionRecord {
                        summary: row_to_summary(row)?,
                        provider: row.get(9)?,
                        cli_session: row.get(10)?,
                    })
                },
            )
            .optional()
    }

    pub fn messages(&self, id: &str) -> rusqlite::Result<Vec<AssistantMessage>> {
        let mut actions = self.actions_of(id)?;
        let mut statement = self.conn.prepare(&format!(
            "SELECT {MESSAGE_COLUMNS} FROM ws_assistant_messages m \
             LEFT JOIN ws_assistant_actions a ON a.answer_message_id = m.id \
             WHERE m.session_id = ?1 ORDER BY m.seq"
        ))?;
        let rows = statement.query_map(params![id], row_to_message)?;
        rows.map(|row| {
            row.map(|mut message| {
                message.actions = actions.remove(&message.id).unwrap_or_default();
                message
            })
        })
        .collect()
    }

    pub fn append(&self, session_id: &str, message: &AssistantMessage) -> rusqlite::Result<i64> {
        let seq: i64 = self.conn.query_row(
            "SELECT COALESCE(MAX(seq), 0) + 1 FROM ws_assistant_messages WHERE session_id = ?1",
            params![session_id],
            |row| row.get(0),
        )?;
        self.conn.execute(
            "INSERT INTO ws_assistant_messages \
             (id, session_id, seq, role, text, activities, citations, created_at) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                message.id,
                session_id,
                seq,
                message.role.as_str(),
                message.text,
                to_json(&message.activities),
                to_json(&message.citations),
                message.created_at
            ],
        )?;
        Ok(seq)
    }

    pub fn insert_actions(
        &self,
        session_id: &str,
        message_id: &str,
        actions: &[AssistantAction],
    ) -> rusqlite::Result<()> {
        for action in actions {
            self.conn.execute(
                "INSERT INTO ws_assistant_actions \
                 (id, session_id, message_id, kind, project_id, unit_id, status, note, proposal, \
                  created_at) \
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                params![
                    action.id,
                    session_id,
                    message_id,
                    action.proposal.kind(),
                    action.proposal.owner_id(),
                    action.proposal.target_id(),
                    action.status.as_str(),
                    action.note,
                    stored_proposal(&action.proposal),
                    action.created_at
                ],
            )?;
        }
        Ok(())
    }

    pub fn action(
        &self,
        session_id: &str,
        action_id: &str,
    ) -> rusqlite::Result<Option<AssistantAction>> {
        self.conn
            .query_row(
                &format!(
                    "SELECT {ACTION_COLUMNS} FROM ws_assistant_actions \
                     WHERE session_id = ?1 AND id = ?2"
                ),
                params![session_id, action_id],
                row_to_action,
            )
            .optional()
            .map(|found| found.map(|(_, action)| action))
    }

    pub fn decide(
        &self,
        action_id: &str,
        decision: &ActionDecision<'_>,
        decided_at: &str,
    ) -> rusqlite::Result<bool> {
        let updated = self.conn.execute(
            "UPDATE ws_assistant_actions              SET status = ?2, note = ?3, decided_at = ?4, answer_message_id = ?5              WHERE id = ?1",
            params![
                action_id,
                decision.status.as_str(),
                decision.note,
                decided_at,
                decision.answer_message_id
            ],
        )?;
        Ok(updated > 0)
    }

    pub fn clear_answer(&self, action_id: &str) -> rusqlite::Result<()> {
        self.conn.execute(
            "UPDATE ws_assistant_actions SET answer_message_id = NULL WHERE id = ?1",
            params![action_id],
        )?;
        Ok(())
    }

    fn actions_of(
        &self,
        session_id: &str,
    ) -> rusqlite::Result<HashMap<String, Vec<AssistantAction>>> {
        let mut statement = self.conn.prepare(&format!(
            "SELECT {ACTION_COLUMNS} FROM ws_assistant_actions \
             WHERE session_id = ?1 ORDER BY created_at, rowid"
        ))?;
        let mut grouped: HashMap<String, Vec<AssistantAction>> = HashMap::new();
        for row in statement.query_map(params![session_id], row_to_action)? {
            let (message_id, action) = row?;
            grouped.entry(message_id).or_default().push(action);
        }
        Ok(grouped)
    }

    pub fn remove_message(&self, id: &str) -> rusqlite::Result<()> {
        self.conn.execute(
            "DELETE FROM ws_assistant_messages WHERE id = ?1",
            params![id],
        )?;
        Ok(())
    }

    pub fn delete(&self, id: &str) -> rusqlite::Result<bool> {
        let transaction = self.conn.unchecked_transaction()?;
        transaction.execute(
            "DELETE FROM ws_assistant_actions WHERE session_id = ?1",
            params![id],
        )?;
        transaction.execute(
            "DELETE FROM ws_assistant_messages WHERE session_id = ?1",
            params![id],
        )?;
        let deleted = transaction.execute(
            "DELETE FROM ws_assistant_sessions WHERE id = ?1",
            params![id],
        )?;
        transaction.commit()?;
        Ok(deleted > 0)
    }
}

fn row_to_summary(row: &Row<'_>) -> rusqlite::Result<AssistantSessionSummary> {
    let kind: String = row.get(2)?;
    Ok(AssistantSessionSummary {
        id: row.get(0)?,
        title: row.get(1)?,
        scope: AssistantScope {
            kind: ScopeKind::parse(&kind),
            novel_id: row.get(3)?,
            project_id: row.get(4)?,
        },
        message_count: row.get(5)?,
        preview: row.get(6)?,
        created_at: row.get(7)?,
        updated_at: row.get(8)?,
    })
}

fn row_to_message(row: &Row<'_>) -> rusqlite::Result<AssistantMessage> {
    let role: String = row.get(1)?;
    let activities: String = row.get(4)?;
    let citations: String = row.get(5)?;
    Ok(AssistantMessage {
        id: row.get(0)?,
        role: Role::parse(&role),
        text: row.get(2)?,
        created_at: row.get(3)?,
        activities: from_json::<String>(&activities),
        citations: from_json::<AssistantCitation>(&citations),
        action_id: row.get(6)?,
        actions: Vec::new(),
    })
}

fn row_to_action(row: &Row<'_>) -> rusqlite::Result<(String, AssistantAction)> {
    let status: String = row.get(5)?;
    let kind: String = row.get(2)?;
    let raw: String = row.get(7)?;
    let proposal = match kind.as_str() {
        LOOKBOOK_KIND => ActionProposal::Lookbook(parse_proposal(&raw)?),
        STORYBOOK_KIND => ActionProposal::Storybook(parse_proposal(&raw)?),
        DICTIONARY_KIND => ActionProposal::Dictionary(parse_proposal(&raw)?),
        _ => ActionProposal::Scripting(scripting_proposal(row, parse_proposal(&raw)?)?),
    };
    let action = AssistantAction {
        id: row.get(0)?,
        proposal,
        status: AssistantActionStatus::parse(&status),
        note: row.get(6)?,
        created_at: row.get(8)?,
    };
    Ok((row.get(1)?, action))
}

fn parse_proposal<T: DeserializeOwned>(raw: &str) -> rusqlite::Result<T> {
    serde_json::from_str(raw)
        .map_err(|error| rusqlite::Error::FromSqlConversionFailure(7, Type::Text, Box::new(error)))
}

fn scripting_proposal(
    row: &Row<'_>,
    stored: StoredProposal,
) -> rusqlite::Result<ScriptingProposal> {
    Ok(ScriptingProposal {
        project_id: row.get(3)?,
        unit_id: row.get(4)?,
        unit: stored.unit,
        unit_no: stored.unit_no,
        unit_title: stored.unit_title,
        summary: stored.summary,
        cast: stored.cast,
        diff: stored.diff,
        incoming: stored.incoming,
    })
}

fn stored_proposal(proposal: &ActionProposal) -> String {
    match proposal {
        ActionProposal::Scripting(proposal) => stored_scripting(proposal),
        ActionProposal::Lookbook(proposal) => serde_json::to_string(proposal).unwrap_or_default(),
        ActionProposal::Storybook(proposal) => serde_json::to_string(proposal).unwrap_or_default(),
        ActionProposal::Dictionary(proposal) => serde_json::to_string(proposal).unwrap_or_default(),
    }
}

fn stored_scripting(proposal: &ScriptingProposal) -> String {
    let stored = StoredProposal {
        unit: proposal.unit.clone(),
        unit_no: proposal.unit_no,
        unit_title: proposal.unit_title.clone(),
        summary: proposal.summary.clone(),
        cast: proposal.cast.clone(),
        diff: proposal.diff.clone(),
        incoming: proposal.incoming.clone(),
    };
    serde_json::to_string(&stored).unwrap_or_default()
}

fn from_json<T: DeserializeOwned>(raw: &str) -> Vec<T> {
    serde_json::from_str(raw).unwrap_or_default()
}

fn to_json<T: serde::Serialize>(items: &[T]) -> String {
    serde_json::to_string(items).unwrap_or_else(|_| "[]".to_string())
}
