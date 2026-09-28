CREATE TABLE ws_assistant_actions (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    project_id INTEGER NOT NULL,
    unit_id TEXT NOT NULL,
    status TEXT NOT NULL,
    note TEXT,
    proposal TEXT NOT NULL,
    answer_message_id TEXT,
    created_at TEXT NOT NULL,
    decided_at TEXT
);
CREATE INDEX ix_ws_assistant_actions_message ON ws_assistant_actions (message_id);
CREATE INDEX ix_ws_assistant_actions_session ON ws_assistant_actions (session_id);
