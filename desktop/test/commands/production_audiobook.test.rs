use crate::features::pipeline::executor::PipelineExecutor;
use crate::infra::backend_client::ClientError;
use crate::testing::audiobook::AudioBook;
use crate::testing::audiobook::CACHE_KEY;
use crate::testing::audiobook::DIALOGUE_ID;
use crate::testing::audiobook::DIALOGUE_TEXT;
use crate::testing::audiobook::FakeSynthesizer;
use crate::testing::audiobook::NARRATION_ID;
use crate::testing::audiobook::NARRATION_TEXT;
use crate::testing::audiobook::NARRATOR;
use crate::testing::audiobook::SPEAKER;
use crate::testing::audiobook::SUBTITLES;
use crate::testing::audiobook::audiobook_dir;
use crate::testing::audiobook::audiobook_of;
use crate::testing::audiobook::config_save;
use crate::testing::audiobook::error_code_of;
use crate::testing::audiobook::generate;
use crate::testing::audiobook::get_book;
use crate::testing::audiobook::get_unit;
use crate::testing::audiobook::narrator_voice;
use crate::testing::audiobook::preview;
use crate::testing::audiobook::read_config_file;
use crate::testing::audiobook::read_unit_file;
use crate::testing::audiobook::scratch_clips;
use crate::testing::audiobook::scripted_audiobook;
use crate::testing::audiobook::segment_path;
use crate::testing::audiobook::segment_request;
use crate::testing::audiobook::speaker_for;
use crate::testing::audiobook::srt_path;
use crate::testing::host::CommandHost;
use crate::testing::host::CommandRun;
use crate::testing::library::wav_bytes;
use crate::testing::novels::code_of;
use crate::testing::novels::workspace_host;
use crate::testing::scripting::get_script;
use crate::testing::scripting::module_state;
use crate::testing::scripting::unit_of;
use serde_json::Value;
use serde_json::json;
use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use tauri::Manager;

const MISSING_ID: i64 = 999;

struct Fixture {
    book: AudioBook,
    folder: PathBuf,
    host: CommandHost,
    synthesizer: Arc<FakeSynthesizer>,
}

impl Fixture {
    fn generate(&self, block_id: &str, text: &str, speaker: &str) -> Value {
        let request = segment_request(text, speaker, self.book.voice_id);
        let record = generate(
            &self.host,
            &self.synthesizer,
            self.book.project_id,
            (&self.book.unit_id, block_id),
            &request,
        )
        .unwrap();
        serde_json::to_value(record).unwrap()
    }

    fn generate_both(&self) {
        self.generate(NARRATION_ID, NARRATION_TEXT, NARRATOR);
        self.generate(DIALOGUE_ID, DIALOGUE_TEXT, SPEAKER);
    }

    fn module(&self) -> Value {
        module_state(&self.host, self.book.project_id, "audiobook")
    }

    fn save_voices(&self, speed: f64) {
        let mut voices = narrator_voice(self.book.voice_id, speed);
        voices[SPEAKER] = json!({ "voice": self.book.voice_id, "speed": 1.0 });
        config_save(&self.host, self.book.project_id, voices).unwrap();
    }

    fn unit_file(&self) -> Option<Value> {
        read_unit_file(&self.folder, self.book.project_id, &self.book.unit_id)
    }

    fn wav(&self, block_id: &str) -> PathBuf {
        segment_path(
            &self.folder,
            self.book.project_id,
            &self.book.unit_id,
            block_id,
        )
    }
}

fn audio_fixture() -> Fixture {
    let (host, folder) = workspace_host();
    let book = scripted_audiobook(&host);
    Fixture {
        book,
        folder,
        host,
        synthesizer: FakeSynthesizer::new(),
    }
}

fn change_narration(fixture: &Fixture, text: &str) {
    let script = get_script(&fixture.host, fixture.book.project_id);
    let mut unit = unit_of(&script, &fixture.book.unit_id);
    unit["blocks"][0]["text"] = json!(text);
    fixture
        .host
        .invoke(
            "preproduction_scripting_unit_save",
            json!({ "projectId": fixture.book.project_id, "unit": unit }),
        )
        .unwrap();
}

fn create_rule(host: &CommandHost, term: &str, pronunciation: &str) {
    host.invoke(
        "library_pronunciation_create",
        json!({ "input": { "term": term, "pronunciation": pronunciation, "caseSensitive": false } }),
    )
    .unwrap();
}

fn finished_pipeline(run: &CommandRun) -> &Value {
    &run.events.last().unwrap()["pipeline"]
}

fn job_fixture() -> Fixture {
    let fixture = audio_fixture();
    fixture.host.manage_audio(fixture.synthesizer.clone());
    fixture
}

fn job_request(fixture: &Fixture, segments: &[(&str, &str, &str)]) -> Value {
    let requests: serde_json::Map<String, Value> = segments
        .iter()
        .map(|(block_id, text, speaker)| {
            let request = segment_request(text, speaker, fixture.book.voice_id);
            (block_id.to_string(), serde_json::to_value(request).unwrap())
        })
        .collect();
    let subtasks: Vec<Value> = segments
        .iter()
        .map(|(block_id, _, _)| json!({ "id": block_id }))
        .collect();
    json!({
        "kind": "audio",
        "projectId": fixture.book.project_id,
        "params": { "requests": requests },
        "tasks": [{ "chapterId": fixture.book.unit_id, "subtasks": subtasks }],
    })
}

fn task_progresses(run: &CommandRun) -> Vec<u64> {
    let mut progresses: Vec<u64> = run
        .events
        .iter()
        .filter(|event| event["type"] == "task")
        .map(|event| event["task"]["progress"].as_u64().unwrap())
        .collect();
    progresses.sort_unstable();
    progresses.dedup();
    progresses
}

fn task_statuses(run: &CommandRun) -> Vec<&str> {
    run.events
        .iter()
        .filter(|event| event["type"] == "task")
        .map(|event| event["task"]["status"].as_str().unwrap())
        .collect()
}

mod audiobook_book {
    use super::*;

    #[test]
    fn is_empty_before_anything_is_saved() {
        let fixture = audio_fixture();

        let book = get_book(&fixture.host, fixture.book.project_id);

        assert_eq!(book, Value::Null);
    }

    #[test]
    fn saves_the_voices_of_the_speakers() {
        let fixture = audio_fixture();
        let voices = narrator_voice(fixture.book.voice_id, 1.25);

        config_save(&fixture.host, fixture.book.project_id, voices.clone()).unwrap();

        let book = get_book(&fixture.host, fixture.book.project_id);
        assert_eq!(book["voices"], voices);
        assert_eq!(book["units"], json!({}));
        let stored = read_config_file(&fixture.folder, fixture.book.project_id).unwrap();
        assert_eq!(stored, json!({ "voices": voices }));
    }

    #[test]
    fn replaces_the_whole_voices_map_on_save() {
        let fixture = audio_fixture();
        let project_id = fixture.book.project_id;
        config_save(&fixture.host, project_id, narrator_voice(1, 1.0)).unwrap();

        let other = json!({ SPEAKER: { "voice": 2, "speed": 0.8 } });
        config_save(&fixture.host, project_id, other.clone()).unwrap();

        assert_eq!(get_book(&fixture.host, project_id)["voices"], other);
    }

    #[test]
    fn lists_the_generated_units_in_the_book() {
        let fixture = audio_fixture();
        fixture.generate_both();

        let book = get_book(&fixture.host, fixture.book.project_id);

        let audio = &book["units"][fixture.book.unit_id.as_str()]["audio"];
        assert_eq!(audio[NARRATION_ID]["text"], NARRATION_TEXT);
        assert_eq!(audio[DIALOGUE_ID]["speaker"], SPEAKER);
    }

    #[test]
    fn returns_an_empty_unit_when_nothing_is_written() {
        let fixture = audio_fixture();

        let unit = get_unit(&fixture.host, fixture.book.project_id, "c9").unwrap();

        assert_eq!(unit, json!({ "audio": {}, "meta": null }));
    }

    #[test]
    fn rejects_a_malformed_unit_id() {
        let fixture = audio_fixture();

        for unit_id in ["../escape", "a b", "", "x/y"] {
            let result = get_unit(&fixture.host, fixture.book.project_id, unit_id);

            assert_eq!(code_of(result), "invalid_input", "unit id {unit_id:?}");
        }
    }

    #[test]
    fn deletes_the_whole_audiobook_folder() {
        let fixture = audio_fixture();
        fixture.generate_both();
        let dir = audiobook_dir(&fixture.folder, fixture.book.project_id);
        assert!(dir.exists());

        let result = fixture.host.invoke(
            "production_audiobook_delete",
            json!({ "projectId": fixture.book.project_id }),
        );

        assert_eq!(result.unwrap(), Value::Null);
        assert!(!dir.exists());
        assert_eq!(
            get_book(&fixture.host, fixture.book.project_id),
            Value::Null
        );
    }

    #[test]
    fn deletes_again_without_failing() {
        let fixture = audio_fixture();
        let args = json!({ "projectId": fixture.book.project_id });

        let first = fixture
            .host
            .invoke("production_audiobook_delete", args.clone());
        let second = fixture.host.invoke("production_audiobook_delete", args);

        assert!(first.is_ok());
        assert!(second.is_ok());
    }

    #[test]
    fn fails_for_a_project_that_does_not_exist() {
        let fixture = audio_fixture();
        let args = json!({ "projectId": MISSING_ID });

        let got = fixture
            .host
            .invoke("production_audiobook_get", args.clone());
        let deleted = fixture.host.invoke("production_audiobook_delete", args);
        let saved = config_save(&fixture.host, MISSING_ID, json!({}));
        let unit = get_unit(&fixture.host, MISSING_ID, "c1");

        for result in [got, deleted, saved, unit] {
            assert_eq!(code_of(result), "not_found");
        }
    }

    #[test]
    fn fails_without_an_open_workspace() {
        let host = CommandHost::new(Vec::new());
        host.manage_novel_services();

        let got = host.invoke("production_audiobook_get", json!({ "projectId": 1 }));
        let saved = config_save(&host, 1, json!({}));

        assert_eq!(code_of(got), "no_workspace");
        assert_eq!(code_of(saved), "no_workspace");
    }

    #[test]
    fn is_removed_with_the_project() {
        let fixture = audio_fixture();
        fixture.generate_both();

        let removed = fixture
            .host
            .invoke(
                "project_delete",
                json!({ "ids": [fixture.book.project_id] }),
            )
            .unwrap();

        assert_eq!(removed, 1);
        let project_dir = fixture
            .folder
            .join("projects")
            .join(fixture.book.project_id.to_string());
        assert!(!project_dir.exists());
    }
}

mod audiobook_segment {
    use super::*;

    #[test]
    fn writes_the_wav_and_the_record() {
        let fixture = audio_fixture();

        let record = fixture.generate(NARRATION_ID, NARRATION_TEXT, NARRATOR);

        assert_eq!(record["text"], NARRATION_TEXT);
        assert_eq!(record["speaker"], NARRATOR);
        assert_eq!(record["voice"], fixture.book.voice_id);
        assert_eq!(record["speed"], 1.0);
        assert_eq!(record["paren"], "");
        assert_eq!(record["source"], CACHE_KEY);
        assert!((record["dur"].as_f64().unwrap() - 0.1).abs() < 0.01);
        assert_eq!(fs::read(fixture.wav(NARRATION_ID)).unwrap(), wav_bytes());
        let stored = fixture.unit_file().unwrap();
        assert_eq!(stored["audio"][NARRATION_ID]["text"], NARRATION_TEXT);
        assert_eq!(
            stored["audio"][NARRATION_ID]["voice"],
            fixture.book.voice_id
        );
    }

    #[test]
    fn asks_the_engine_of_the_voice_for_the_text() {
        let fixture = audio_fixture();

        fixture.generate(NARRATION_ID, NARRATION_TEXT, NARRATOR);

        let requests = fixture.synthesizer.requests();
        assert_eq!(requests.len(), 1);
        assert_eq!(requests[0].model, "local-engine");
        assert_eq!(requests[0].preset, "narrator");
        assert_eq!(requests[0].text, NARRATION_TEXT);
    }

    #[test]
    fn speaks_the_trimmed_text_and_records_the_original() {
        let fixture = audio_fixture();
        let padded = format!("  {NARRATION_TEXT}  ");

        let record = fixture.generate(NARRATION_ID, &padded, NARRATOR);

        assert_eq!(
            fixture.synthesizer.texts(),
            vec![NARRATION_TEXT.to_string()]
        );
        assert_eq!(record["text"], padded);
    }

    #[test]
    fn keeps_every_block_of_the_unit() {
        let fixture = audio_fixture();

        fixture.generate_both();

        let audio = fixture.unit_file().unwrap()["audio"].clone();
        assert_eq!(audio.as_object().unwrap().len(), 2);
        assert!(fixture.wav(NARRATION_ID).is_file());
        assert!(fixture.wav(DIALOGUE_ID).is_file());
    }

    #[test]
    fn replaces_the_record_and_the_wav_when_regenerated() {
        let fixture = audio_fixture();
        fixture.generate(NARRATION_ID, "First take", NARRATOR);

        fixture.generate(NARRATION_ID, "Second take", NARRATOR);

        let audio = fixture.unit_file().unwrap()["audio"].clone();
        assert_eq!(audio.as_object().unwrap().len(), 1);
        assert_eq!(audio[NARRATION_ID]["text"], "Second take");
        assert_eq!(fixture.synthesizer.texts().len(), 2);
        assert!(scratch_clips(&fixture.folder, fixture.book.project_id).is_empty());
    }

    #[test]
    fn keeps_the_subtitles_beside_the_wav() {
        let fixture = audio_fixture();
        fixture.synthesizer.with_subtitles(Some(SUBTITLES));

        fixture.generate(DIALOGUE_ID, DIALOGUE_TEXT, SPEAKER);

        let srt = srt_path(
            &fixture.folder,
            fixture.book.project_id,
            &fixture.book.unit_id,
            DIALOGUE_ID,
        );
        assert_eq!(fs::read_to_string(srt).unwrap(), SUBTITLES);
    }

    #[test]
    fn removes_the_old_subtitles_when_none_come_back() {
        let fixture = audio_fixture();
        fixture.synthesizer.with_subtitles(Some(SUBTITLES));
        fixture.generate(DIALOGUE_ID, DIALOGUE_TEXT, SPEAKER);
        fixture.synthesizer.with_subtitles(None);

        fixture.generate(DIALOGUE_ID, DIALOGUE_TEXT, SPEAKER);

        let srt = srt_path(
            &fixture.folder,
            fixture.book.project_id,
            &fixture.book.unit_id,
            DIALOGUE_ID,
        );
        assert!(!srt.exists());
        assert!(fixture.wav(DIALOGUE_ID).is_file());
    }

    #[test]
    fn applies_the_pronunciation_rules_of_the_voice() {
        let fixture = audio_fixture();
        create_rule(&fixture.host, "Dr", "Doctor");

        let record = fixture.generate(DIALOGUE_ID, "Dr Who", SPEAKER);

        assert_eq!(fixture.synthesizer.texts(), vec!["Doctor Who".to_string()]);
        assert_eq!(record["text"], "Dr Who");
    }

    #[test]
    fn restores_the_written_words_in_the_subtitles() {
        let fixture = audio_fixture();
        create_rule(&fixture.host, "Dr", "Doctor");
        let spoken = "1\n00:00:00,000 --> 00:00:01,000\nDoctor Who\n\n";
        fixture.synthesizer.with_subtitles(Some(spoken));

        fixture.generate(DIALOGUE_ID, "Dr Who", SPEAKER);

        let srt = srt_path(
            &fixture.folder,
            fixture.book.project_id,
            &fixture.book.unit_id,
            DIALOGUE_ID,
        );
        let written = fs::read_to_string(srt).unwrap();
        assert!(written.contains("Dr Who"));
        assert!(!written.contains("Doctor"));
    }

    #[test]
    fn rejects_a_blank_text_before_speaking() {
        let fixture = audio_fixture();
        let request = segment_request("   ", NARRATOR, fixture.book.voice_id);

        let result = generate(
            &fixture.host,
            &fixture.synthesizer,
            fixture.book.project_id,
            (&fixture.book.unit_id, NARRATION_ID),
            &request,
        );

        assert_eq!(error_code_of(result), "invalid_input");
        assert!(fixture.synthesizer.requests().is_empty());
    }

    #[test]
    fn rejects_a_speed_outside_the_supported_range() {
        let fixture = audio_fixture();

        for speed in [0.4, 2.1, f64::NAN, f64::INFINITY, 0.0] {
            let mut request = segment_request(NARRATION_TEXT, NARRATOR, fixture.book.voice_id);
            request.speed = speed;

            let result = generate(
                &fixture.host,
                &fixture.synthesizer,
                fixture.book.project_id,
                (&fixture.book.unit_id, NARRATION_ID),
                &request,
            );

            assert_eq!(error_code_of(result), "invalid_input", "speed {speed}");
        }
        assert!(fixture.synthesizer.requests().is_empty());
        assert!(!fixture.wav(NARRATION_ID).exists());
    }

    #[test]
    fn rejects_a_malformed_unit_or_block_id() {
        let fixture = audio_fixture();
        let request = segment_request(NARRATION_TEXT, NARRATOR, fixture.book.voice_id);

        for segment in [
            ("../escape", "b1"),
            ("c1", "../b1"),
            ("c1", "a/b"),
            ("", "b1"),
        ] {
            let result = generate(
                &fixture.host,
                &fixture.synthesizer,
                fixture.book.project_id,
                segment,
                &request,
            );

            assert_eq!(
                error_code_of(result),
                "invalid_input",
                "segment {segment:?}"
            );
        }
        assert!(fixture.synthesizer.requests().is_empty());
    }

    #[test]
    fn fails_when_the_voice_does_not_exist() {
        let fixture = audio_fixture();
        let request = segment_request(NARRATION_TEXT, NARRATOR, MISSING_ID);

        let result = generate(
            &fixture.host,
            &fixture.synthesizer,
            fixture.book.project_id,
            (&fixture.book.unit_id, NARRATION_ID),
            &request,
        );

        assert_eq!(error_code_of(result), "not_found");
        assert!(fixture.unit_file().is_none());
    }

    #[test]
    fn fails_when_the_project_does_not_exist() {
        let fixture = audio_fixture();
        let request = segment_request(NARRATION_TEXT, NARRATOR, fixture.book.voice_id);

        let result = generate(
            &fixture.host,
            &fixture.synthesizer,
            MISSING_ID,
            ("c1", NARRATION_ID),
            &request,
        );

        assert_eq!(error_code_of(result), "not_found");
    }

    #[test]
    fn fails_when_the_backend_is_offline() {
        let fixture = audio_fixture();
        let offline = ClientError::Unreachable("connection refused".to_string());
        fixture.synthesizer.fail_for("", offline);
        let request = segment_request(NARRATION_TEXT, NARRATOR, fixture.book.voice_id);

        let result = generate(
            &fixture.host,
            &fixture.synthesizer,
            fixture.book.project_id,
            (&fixture.book.unit_id, NARRATION_ID),
            &request,
        );

        assert_eq!(error_code_of(result), "backend_failed");
        assert!(!fixture.wav(NARRATION_ID).exists());
        assert!(fixture.unit_file().is_none());
    }

    #[test]
    fn fails_when_the_engine_rejects_the_text() {
        let fixture = audio_fixture();
        let rejected = ClientError::Api {
            status: 500,
            code: "SYNTHESIS_FAILED".to_string(),
            message: "no audio".to_string(),
        };
        fixture.synthesizer.fail_for("", rejected);
        let request = segment_request(NARRATION_TEXT, NARRATOR, fixture.book.voice_id);

        let result = generate(
            &fixture.host,
            &fixture.synthesizer,
            fixture.book.project_id,
            (&fixture.book.unit_id, NARRATION_ID),
            &request,
        );

        let error = result.unwrap_err();
        assert_eq!(error.detail, "SYNTHESIS_FAILED: no audio");
        assert_eq!(
            serde_json::to_value(error).unwrap()["code"],
            "backend_failed"
        );
    }

    #[test]
    fn keeps_the_previous_audio_when_a_retake_fails() {
        let fixture = audio_fixture();
        fixture.generate(NARRATION_ID, "First take", NARRATOR);
        let offline = ClientError::Unreachable("down".to_string());
        fixture.synthesizer.fail_for("Second", offline);
        let request = segment_request("Second take", NARRATOR, fixture.book.voice_id);

        let result = generate(
            &fixture.host,
            &fixture.synthesizer,
            fixture.book.project_id,
            (&fixture.book.unit_id, NARRATION_ID),
            &request,
        );

        assert!(result.is_err());
        let stored = fixture.unit_file().unwrap();
        assert_eq!(stored["audio"][NARRATION_ID]["text"], "First take");
        assert_eq!(fs::read(fixture.wav(NARRATION_ID)).unwrap(), wav_bytes());
    }

    #[test]
    fn saves_nothing_when_cancelled_after_speaking() {
        let fixture = audio_fixture();
        let request = segment_request(NARRATION_TEXT, NARRATOR, fixture.book.voice_id);
        let voice = speaker_for(&fixture.host, &fixture.synthesizer);

        let record = audiobook_of(&fixture.host)
            .generate_unless(
                fixture.book.project_id,
                &fixture.book.unit_id,
                NARRATION_ID,
                &request,
                &voice,
                &AtomicBool::new(true),
            )
            .unwrap();

        assert!(record.is_none());
        assert!(!fixture.wav(NARRATION_ID).exists());
        assert!(fixture.unit_file().is_none());
        assert!(scratch_clips(&fixture.folder, fixture.book.project_id).is_empty());
    }

    #[test]
    fn reads_back_the_audio_of_a_segment() {
        let fixture = audio_fixture();
        fixture.generate(NARRATION_ID, NARRATION_TEXT, NARRATOR);

        let bytes = audiobook_of(&fixture.host)
            .segment_audio(fixture.book.project_id, &fixture.book.unit_id, NARRATION_ID)
            .unwrap();

        assert_eq!(bytes, wav_bytes());
    }

    #[test]
    fn has_no_audio_for_a_segment_not_generated() {
        let fixture = audio_fixture();

        let result = audiobook_of(&fixture.host).segment_audio(
            fixture.book.project_id,
            &fixture.book.unit_id,
            NARRATION_ID,
        );

        assert_eq!(error_code_of(result), "not_found");
    }

    #[test]
    fn refuses_to_read_audio_outside_the_unit() {
        let fixture = audio_fixture();

        let result = audiobook_of(&fixture.host).segment_audio(
            fixture.book.project_id,
            &fixture.book.unit_id,
            "../../../script",
        );

        assert_eq!(error_code_of(result), "invalid_input");
    }
}

mod audiobook_preview {
    use super::*;

    #[test]
    fn returns_the_audio_of_the_voice() {
        let fixture = audio_fixture();

        let bytes = preview(
            &fixture.host,
            &fixture.synthesizer,
            fixture.book.project_id,
            fixture.book.voice_id,
            1.0,
            "  Try this voice ",
        )
        .unwrap();

        assert_eq!(bytes, wav_bytes());
        assert_eq!(
            fixture.synthesizer.texts(),
            vec!["Try this voice".to_string()]
        );
    }

    #[test]
    fn leaves_the_project_untouched() {
        let fixture = audio_fixture();

        preview(
            &fixture.host,
            &fixture.synthesizer,
            fixture.book.project_id,
            fixture.book.voice_id,
            1.0,
            "Try this voice",
        )
        .unwrap();

        assert!(read_config_file(&fixture.folder, fixture.book.project_id).is_none());
        assert!(fixture.unit_file().is_none());
        assert!(scratch_clips(&fixture.folder, fixture.book.project_id).is_empty());
    }

    #[test]
    fn rejects_a_blank_text_and_a_bad_speed() {
        let fixture = audio_fixture();

        for (speed, text) in [(1.0, "  "), (0.4, "Hello"), (2.5, "Hello")] {
            let result = preview(
                &fixture.host,
                &fixture.synthesizer,
                fixture.book.project_id,
                fixture.book.voice_id,
                speed,
                text,
            );

            assert_eq!(error_code_of(result), "invalid_input", "{speed} {text:?}");
        }
        assert!(fixture.synthesizer.requests().is_empty());
    }

    #[test]
    fn fails_when_the_voice_does_not_exist() {
        let fixture = audio_fixture();

        let result = preview(
            &fixture.host,
            &fixture.synthesizer,
            fixture.book.project_id,
            MISSING_ID,
            1.0,
            "Hello",
        );

        assert_eq!(error_code_of(result), "not_found");
    }

    #[test]
    fn fails_when_the_backend_is_offline() {
        let fixture = audio_fixture();
        let offline = ClientError::Unreachable("down".to_string());
        fixture.synthesizer.fail_for("", offline);

        let result = preview(
            &fixture.host,
            &fixture.synthesizer,
            fixture.book.project_id,
            fixture.book.voice_id,
            1.0,
            "Hello",
        );

        assert_eq!(error_code_of(result), "backend_failed");
    }
}

mod audiobook_progress {
    use super::*;

    #[test]
    fn starts_idle() {
        let fixture = audio_fixture();

        let state = fixture.module();

        assert_eq!(state["state"], "idle");
        assert_eq!(state["done"], 0);
        assert_eq!(state["total"], 1);
        assert_eq!(state["note"], "0/1 chapters");
    }

    #[test]
    fn is_doing_while_some_segments_are_missing() {
        let fixture = audio_fixture();
        fixture.save_voices(1.0);

        fixture.generate(NARRATION_ID, NARRATION_TEXT, NARRATOR);

        let state = fixture.module();
        assert_eq!(state["state"], "doing");
        assert_eq!(state["done"], 0);
    }

    #[test]
    fn is_done_when_every_segment_matches_the_script() {
        let fixture = audio_fixture();
        fixture.save_voices(1.0);

        fixture.generate_both();

        let state = fixture.module();
        assert_eq!(state["state"], "done");
        assert_eq!(state["done"], 1);
        assert_eq!(state["note"], "1/1 chapters");
    }

    #[test]
    fn turns_stale_when_the_script_text_changes() {
        let fixture = audio_fixture();
        fixture.save_voices(1.0);
        fixture.generate_both();

        change_narration(&fixture, "A different opening");

        let state = fixture.module();
        assert_eq!(state["state"], "stale");
        assert_eq!(state["done"], 0);
        assert_eq!(state["note"], "0/1 chapters · 1 need review");
    }

    #[test]
    fn turns_stale_when_the_speed_of_a_speaker_changes() {
        let fixture = audio_fixture();
        fixture.save_voices(1.0);
        fixture.generate_both();

        fixture.save_voices(1.2);

        assert_eq!(fixture.module()["state"], "stale");
    }

    #[test]
    fn turns_stale_when_the_voice_of_a_speaker_changes() {
        let fixture = audio_fixture();
        fixture.save_voices(1.0);
        fixture.generate_both();

        config_save(&fixture.host, fixture.book.project_id, json!({})).unwrap();

        assert_eq!(fixture.module()["state"], "stale");
    }

    #[test]
    fn is_stale_when_the_speakers_have_no_voice_set() {
        let fixture = audio_fixture();

        fixture.generate_both();

        assert_eq!(fixture.module()["state"], "stale");
    }

    #[test]
    fn is_done_again_after_regenerating_the_stale_segment() {
        let fixture = audio_fixture();
        fixture.save_voices(1.0);
        fixture.generate_both();
        change_narration(&fixture, "A different opening");

        fixture.generate(NARRATION_ID, "A different opening", NARRATOR);

        assert_eq!(fixture.module()["state"], "done");
    }

    #[test]
    fn goes_back_to_idle_after_the_audiobook_is_deleted() {
        let fixture = audio_fixture();
        fixture.save_voices(1.0);
        fixture.generate_both();

        fixture
            .host
            .invoke(
                "production_audiobook_delete",
                json!({ "projectId": fixture.book.project_id }),
            )
            .unwrap();

        assert_eq!(fixture.module()["state"], "idle");
    }
}

mod audiobook_job {
    use super::*;

    fn both_segments() -> [(&'static str, &'static str, &'static str); 2] {
        [
            (NARRATION_ID, NARRATION_TEXT, NARRATOR),
            (DIALOGUE_ID, DIALOGUE_TEXT, SPEAKER),
        ]
    }

    #[test]
    fn generates_every_segment_of_the_unit() {
        let fixture = job_fixture();

        let run = fixture
            .host
            .run_pipeline(job_request(&fixture, &both_segments()));

        assert_eq!(task_statuses(&run).last(), Some(&"completed"));
        let finished = finished_pipeline(&run);
        assert_eq!(finished["status"], "completed");
        assert_eq!(
            finished["tasks"][0]["result"],
            "saved 2 segments (0.20s of audio)"
        );
        let audio = fixture.unit_file().unwrap()["audio"].clone();
        assert_eq!(audio[NARRATION_ID]["text"], NARRATION_TEXT);
        assert_eq!(audio[DIALOGUE_ID]["speaker"], SPEAKER);
        assert!(fixture.wav(NARRATION_ID).is_file());
        assert!(fixture.wav(DIALOGUE_ID).is_file());
    }

    #[test]
    fn feeds_the_progress_of_the_audiobook_module() {
        let fixture = job_fixture();
        fixture.save_voices(1.0);

        fixture
            .host
            .run_pipeline(job_request(&fixture, &both_segments()));

        assert_eq!(fixture.module()["state"], "done");
    }

    #[test]
    fn reports_progress_as_each_segment_finishes() {
        let fixture = job_fixture();

        let run = fixture
            .host
            .run_pipeline(job_request(&fixture, &both_segments()));

        assert_eq!(task_progresses(&run), vec![0, 50, 100]);
        assert_eq!(finished_pipeline(&run)["tasks"][0]["progress"], 100);
    }

    #[test]
    fn counts_a_failed_segment_toward_progress() {
        let fixture = job_fixture();
        let offline = ClientError::Unreachable("down".to_string());
        fixture.synthesizer.fail_for(DIALOGUE_TEXT, offline);

        let run = fixture
            .host
            .run_pipeline(job_request(&fixture, &both_segments()));

        assert_eq!(task_progresses(&run), vec![0, 50, 100]);
        assert_eq!(finished_pipeline(&run)["tasks"][0]["status"], "failed");
    }

    #[test]
    fn fails_only_the_segments_the_engine_rejects() {
        let fixture = job_fixture();
        let offline = ClientError::Unreachable("down".to_string());
        fixture.synthesizer.fail_for(DIALOGUE_TEXT, offline);

        let run = fixture
            .host
            .run_pipeline(job_request(&fixture, &both_segments()));

        let finished = finished_pipeline(&run);
        assert_eq!(finished["status"], "failed");
        let task = &finished["tasks"][0];
        assert_eq!(task["status"], "failed");
        let error = task["error"].as_str().unwrap();
        assert!(error.starts_with("1 of 2 segments failed"), "{error}");
        let audio = fixture.unit_file().unwrap()["audio"].clone();
        assert!(audio.get(NARRATION_ID).is_some());
        assert!(audio.get(DIALOGUE_ID).is_none());
        assert!(fixture.wav(NARRATION_ID).is_file());
        assert!(!fixture.wav(DIALOGUE_ID).exists());
    }

    #[test]
    fn cancels_without_saving_the_segment_in_flight() {
        let fixture = job_fixture();
        let app = fixture.host.handle();
        fixture.synthesizer.on_request(move |_| {
            app.state::<PipelineExecutor>().cancel();
        });
        let segments = [(NARRATION_ID, NARRATION_TEXT, NARRATOR)];

        let run = fixture.host.run_pipeline(job_request(&fixture, &segments));

        assert_eq!(task_statuses(&run).last(), Some(&"cancelled"));
        assert!(!fixture.wav(NARRATION_ID).exists());
        assert!(fixture.unit_file().is_none());
    }

    #[test]
    fn rejects_a_start_without_requests() {
        let fixture = job_fixture();
        let mut request = job_request(&fixture, &both_segments());
        request["params"] = json!({});

        let run = fixture.host.run_pipeline(request);

        assert_eq!(code_of(run.result), "invalid_input");
    }

    #[test]
    fn rejects_a_segment_without_a_usable_request() {
        let fixture = job_fixture();
        let blank = job_request(&fixture, &[(NARRATION_ID, "   ", NARRATOR)]);
        let mut unknown = job_request(&fixture, &both_segments());
        unknown["tasks"][0]["subtasks"] = json!([{ "id": "b9" }]);
        let mut unsafe_id = job_request(&fixture, &both_segments());
        unsafe_id["tasks"][0]["subtasks"] = json!([{ "id": "../b1" }]);

        for request in [blank, unknown, unsafe_id] {
            let run = fixture.host.run_pipeline(request);

            assert_eq!(code_of(run.result), "invalid_input");
        }
        assert!(fixture.synthesizer.requests().is_empty());
    }

    #[test]
    fn rejects_a_unit_without_segments_or_with_a_bad_id() {
        let fixture = job_fixture();
        let mut empty = job_request(&fixture, &both_segments());
        empty["tasks"][0]["subtasks"] = json!([]);
        let mut malformed = job_request(&fixture, &both_segments());
        malformed["tasks"][0]["chapterId"] = json!("../unit");

        for request in [empty, malformed] {
            let run = fixture.host.run_pipeline(request);

            assert_eq!(code_of(run.result), "invalid_input");
        }
    }

    #[test]
    fn rejects_a_project_that_does_not_exist() {
        let fixture = job_fixture();
        let mut request = job_request(&fixture, &both_segments());
        request["projectId"] = json!(MISSING_ID);

        let run = fixture.host.run_pipeline(request);

        assert_eq!(code_of(run.result), "not_found");
    }
}
