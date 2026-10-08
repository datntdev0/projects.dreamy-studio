CREATE TABLE ws_library_pronunciations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    term TEXT NOT NULL,
    pronunciation TEXT NOT NULL,
    case_sensitive INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    scope TEXT NOT NULL DEFAULT 'global',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX idx_ws_library_pronunciations_created_at ON ws_library_pronunciations (created_at);

CREATE TABLE ws_library_pronunciation_voices (
    pronunciation_id INTEGER NOT NULL REFERENCES ws_library_pronunciations (id) ON DELETE CASCADE,
    voice_id INTEGER NOT NULL REFERENCES ws_library_voices (id) ON DELETE CASCADE,
    PRIMARY KEY (pronunciation_id, voice_id)
);

CREATE INDEX idx_ws_library_pronunciation_voices_voice_id ON ws_library_pronunciation_voices (voice_id);
