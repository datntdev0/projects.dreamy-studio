CREATE TABLE ws_workflow_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    template TEXT NOT NULL,
    mode TEXT NOT NULL,
    run_order TEXT NOT NULL,
    status TEXT NOT NULL,
    beat_seconds INTEGER NOT NULL,
    max_attempts INTEGER NOT NULL,
    steps TEXT NOT NULL,
    gates TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE ws_workflow_chapters (
    run_id INTEGER NOT NULL,
    chapter_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    title TEXT NOT NULL,
    priority INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (run_id, chapter_id)
);

CREATE TABLE ws_workflow_cells (
    run_id INTEGER NOT NULL,
    chapter_id TEXT NOT NULL,
    step TEXT NOT NULL,
    state TEXT NOT NULL,
    progress INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    attempts INTEGER NOT NULL DEFAULT 0,
    wait_reason TEXT,
    pipeline_id INTEGER,
    feedback TEXT NOT NULL DEFAULT '[]',
    output TEXT,
    PRIMARY KEY (run_id, chapter_id, step)
);

CREATE TABLE ws_workflow_checks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id INTEGER NOT NULL,
    chapter_id TEXT NOT NULL,
    step TEXT NOT NULL,
    attempt INTEGER NOT NULL,
    layer TEXT NOT NULL,
    pass INTEGER NOT NULL,
    score REAL,
    issues TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX ix_ws_workflow_checks_cell ON ws_workflow_checks (run_id, chapter_id, step, attempt);

CREATE TABLE ws_workflow_deliverables (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id INTEGER NOT NULL,
    chapter_id TEXT NOT NULL,
    step TEXT NOT NULL,
    summary TEXT NOT NULL,
    ref TEXT NOT NULL DEFAULT 'null',
    saved_at TEXT NOT NULL
);
CREATE INDEX ix_ws_workflow_deliverables_run ON ws_workflow_deliverables (run_id);

CREATE TABLE ws_workflow_reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id INTEGER NOT NULL,
    chapter_id TEXT NOT NULL,
    step TEXT NOT NULL,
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
    chapter_id TEXT,
    text TEXT NOT NULL
);
CREATE INDEX ix_ws_workflow_log_run ON ws_workflow_log (run_id);
