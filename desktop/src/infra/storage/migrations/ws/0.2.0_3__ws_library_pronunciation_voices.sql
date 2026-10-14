CREATE TABLE ws_library_pronunciation_voices (
    pronunciation_id INTEGER NOT NULL REFERENCES ws_library_pronunciations (id) ON DELETE CASCADE,
    voice_id INTEGER NOT NULL REFERENCES ws_library_voices (id) ON DELETE CASCADE,
    PRIMARY KEY (pronunciation_id, voice_id)
);

CREATE INDEX idx_ws_library_pronunciation_voices_voice_id ON ws_library_pronunciation_voices (voice_id);
