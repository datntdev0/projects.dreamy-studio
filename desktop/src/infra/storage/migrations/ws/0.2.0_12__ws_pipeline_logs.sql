CREATE TABLE ws_pipeline_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pipeline_id INTEGER NOT NULL REFERENCES ws_pipeline_history (id) ON DELETE CASCADE,
    task_id INTEGER,
    time TEXT NOT NULL,
    level TEXT NOT NULL,
    text TEXT NOT NULL
);
CREATE INDEX ix_ws_pipeline_logs_pipeline ON ws_pipeline_logs (pipeline_id, id);
