DROP TABLE IF EXISTS ws_workflow_log;
DROP TABLE IF EXISTS ws_workflow_reviews;
DROP TABLE IF EXISTS ws_workflow_deliverables;
DROP TABLE IF EXISTS ws_workflow_checks;
DROP TABLE IF EXISTS ws_workflow_cells;
DROP TABLE IF EXISTS ws_workflow_chapters;
DROP TABLE IF EXISTS ws_workflow_runs;

CREATE TABLE ws_workflow_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    template TEXT NOT NULL,
    mode TEXT NOT NULL,
    overwrite INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    beat_seconds INTEGER NOT NULL,
    max_attempts INTEGER NOT NULL,
    narration TEXT NOT NULL DEFAULT 'cast',
    heading INTEGER NOT NULL DEFAULT 1,
    pause INTEGER NOT NULL DEFAULT 1,
    steps TEXT NOT NULL,
    gates TEXT NOT NULL,
    planned TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE ws_workflow_chapters (
    run_id INTEGER NOT NULL,
    chapter_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    title TEXT NOT NULL,
    PRIMARY KEY (run_id, chapter_id)
);

CREATE TABLE ws_workflow_tasks (
    run_id INTEGER NOT NULL,
    step TEXT NOT NULL,
    task_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    label TEXT NOT NULL,
    scope TEXT NOT NULL DEFAULT '{"chapterIds":[],"entryId":null}',
    state TEXT NOT NULL,
    progress INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    attempts INTEGER NOT NULL DEFAULT 0,
    wait_reason TEXT,
    pipeline_id INTEGER,
    feedback TEXT NOT NULL DEFAULT '[]',
    output TEXT,
    PRIMARY KEY (run_id, step, task_id)
);

CREATE TABLE ws_workflow_checks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id INTEGER NOT NULL,
    step TEXT NOT NULL,
    task_id TEXT NOT NULL,
    attempt INTEGER NOT NULL,
    layer TEXT NOT NULL,
    pass INTEGER NOT NULL,
    score REAL,
    issues TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX ix_ws_workflow_checks_task ON ws_workflow_checks (run_id, step, task_id, attempt);

CREATE TABLE ws_workflow_deliverables (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id INTEGER NOT NULL,
    step TEXT NOT NULL,
    task_id TEXT NOT NULL,
    summary TEXT NOT NULL,
    ref TEXT NOT NULL DEFAULT 'null',
    saved_at TEXT NOT NULL
);
CREATE INDEX ix_ws_workflow_deliverables_run ON ws_workflow_deliverables (run_id);

CREATE TABLE ws_workflow_reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id INTEGER NOT NULL,
    step TEXT NOT NULL,
    task_id TEXT NOT NULL,
    summary TEXT NOT NULL,
    checks TEXT NOT NULL,
    created_at TEXT NOT NULL,
    decision TEXT,
    resolved_at TEXT
);
CREATE INDEX ix_ws_workflow_reviews_run ON ws_workflow_reviews (run_id);

CREATE TABLE ws_workflow_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id INTEGER NOT NULL,
    time TEXT NOT NULL,
    level TEXT NOT NULL,
    step TEXT,
    task_id TEXT,
    text TEXT NOT NULL
);
CREATE INDEX ix_ws_workflow_log_run ON ws_workflow_log (run_id);
