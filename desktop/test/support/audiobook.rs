use serde_json::Value;
use serde_json::json;
use std::fs;
use std::path::Path;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::Mutex;
use tauri::AppHandle;
use tauri::Manager;
use tauri::test::MockRuntime;

use crate::commands::production_audiobook::VoiceContext;
use crate::commands::production_audiobook::generate_segment;
use crate::commands::production_audiobook::preview_voice;
use crate::features::backend::models::SynthesisRequest;
use crate::features::backend::models::SynthesizedAudio;
use crate::features::backend::service::Synthesizer;
use crate::features::library::service::LibraryService;
use crate::features::production::audiobook::models::AudioRecord;
use crate::features::production::audiobook::models::SegmentRequest;
use crate::features::production::audiobook::service::AudiobookWorkspace;
use crate::features::production::audiobook::voice::LibrarySpeaker;
use crate::features::project::service::ProjectService;
use crate::features::workspace::sessions::WorkspaceSessions;
use crate::infra::backend_client::ClientError;
use crate::models::error::AppResult;
use crate::testing::host::CALLER_LABEL;
use crate::testing::host::CommandHost;
use crate::testing::library::create_voice;
use crate::testing::library::id_of;
use crate::testing::library::wav_bytes;
use crate::testing::scripting::audiobook_script;
use crate::testing::scripting::block_json;
use crate::testing::scripting::chapter_unit;
use crate::testing::scripting::create_script;
use crate::testing::scripting::project_with_chapters;

pub const CACHE_KEY: &str = "cache-key";
pub const NARRATION_ID: &str = "b1";
pub const DIALOGUE_ID: &str = "b2";
pub const NARRATION_TEXT: &str = "Once upon a time";
pub const DIALOGUE_TEXT: &str = "Hello there";
pub const NARRATOR: &str = "narr";
pub const SPEAKER: &str = "alice";
pub const SUBTITLES: &str = "1\n00:00:00,000 --> 00:00:02,000\nHello there\n\n";

type RequestHook = Arc<dyn Fn(&SynthesisRequest) + Send + Sync>;

pub struct AudioBook {
    pub project_id: i64,
    pub unit_id: String,
    pub voice_id: i64,
}

#[derive(Default)]
pub struct FakeSynthesizer {
    failures: Mutex<Vec<(String, ClientError)>>,
    hook: Mutex<Option<RequestHook>>,
    requests: Mutex<Vec<SynthesisRequest>>,
    subtitles: Mutex<Option<String>>,
}

impl FakeSynthesizer {
    pub fn new() -> Arc<Self> {
        Arc::new(Self::default())
    }

    pub fn fail_for(&self, text: &str, error: ClientError) {
        self.failures
            .lock()
            .unwrap()
            .push((text.to_string(), error));
    }

    pub fn on_request(&self, hook: impl Fn(&SynthesisRequest) + Send + Sync + 'static) {
        *self.hook.lock().unwrap() = Some(Arc::new(hook));
    }

    pub fn requests(&self) -> Vec<SynthesisRequest> {
        self.requests.lock().unwrap().clone()
    }

    pub fn texts(&self) -> Vec<String> {
        self.requests()
            .into_iter()
            .map(|request| request.text)
            .collect()
    }

    pub fn with_subtitles(&self, subtitles: Option<&str>) {
        *self.subtitles.lock().unwrap() = subtitles.map(str::to_string);
    }
}

impl Synthesizer for FakeSynthesizer {
    fn synthesize(&self, request: &SynthesisRequest) -> Result<SynthesizedAudio, ClientError> {
        self.requests.lock().unwrap().push(request.clone());
        let hook = self.hook.lock().unwrap().clone();
        if let Some(hook) = hook {
            hook(request);
        }
        let failure = self
            .failures
            .lock()
            .unwrap()
            .iter()
            .find(|(text, _)| request.text.contains(text.as_str()))
            .map(|(_, error)| error.clone());
        if let Some(error) = failure {
            return Err(error);
        }
        Ok(SynthesizedAudio {
            bytes: wav_bytes(),
            duration_ms: Some(100),
            cached: false,
            cache_key: Some(CACHE_KEY.to_string()),
            subtitles: self.subtitles.lock().unwrap().clone(),
        })
    }
}

pub fn audiobook_dir(folder: &Path, project_id: i64) -> PathBuf {
    folder
        .join("projects")
        .join(project_id.to_string())
        .join("audiobook")
}

pub fn audiobook_of(host: &CommandHost) -> AudiobookWorkspace {
    let handle = host.handle();
    let service = handle.state::<ProjectService>();
    let session = handle.state::<WorkspaceSessions>().of(CALLER_LABEL);
    AudiobookWorkspace::new(service.open(&session).unwrap())
}

pub fn config_save(host: &CommandHost, project_id: i64, voices: Value) -> Result<Value, Value> {
    host.invoke(
        "production_audiobook_config_save",
        json!({ "projectId": project_id, "config": { "voices": voices } }),
    )
}

pub fn error_code_of<T: std::fmt::Debug>(result: AppResult<T>) -> String {
    let error = serde_json::to_value(result.unwrap_err()).unwrap();
    error["code"].as_str().unwrap().to_string()
}

pub fn generate(
    host: &CommandHost,
    synthesizer: &Arc<FakeSynthesizer>,
    project_id: i64,
    segment: (&str, &str),
    request: &SegmentRequest,
) -> AppResult<AudioRecord> {
    let app = host.handle();
    let service = app.state::<ProjectService>();
    let session = app.state::<WorkspaceSessions>().of(CALLER_LABEL);
    let library = app.state::<LibraryService>();
    let context = VoiceContext {
        library: &library,
        synthesizer: synthesizer.clone(),
    };
    generate_segment(&service, &session, context, project_id, segment, request)
}

pub fn get_book(host: &CommandHost, project_id: i64) -> Value {
    host.invoke(
        "production_audiobook_get",
        json!({ "projectId": project_id }),
    )
    .unwrap()
}

pub fn get_unit(host: &CommandHost, project_id: i64, unit_id: &str) -> Result<Value, Value> {
    host.invoke(
        "production_audiobook_unit_get",
        json!({ "projectId": project_id, "unitId": unit_id }),
    )
}

pub fn narrator_voice(voice_id: i64, speed: f64) -> Value {
    json!({ NARRATOR: { "voice": voice_id, "speed": speed } })
}

pub fn preview(
    host: &CommandHost,
    synthesizer: &Arc<FakeSynthesizer>,
    project_id: i64,
    voice_id: i64,
    speed: f64,
    text: &str,
) -> AppResult<Vec<u8>> {
    let app = host.handle();
    let service = app.state::<ProjectService>();
    let session = app.state::<WorkspaceSessions>().of(CALLER_LABEL);
    let library = app.state::<LibraryService>();
    let context = VoiceContext {
        library: &library,
        synthesizer: synthesizer.clone(),
    };
    preview_voice(
        &service, &session, context, project_id, voice_id, speed, text,
    )
}

pub fn read_config_file(folder: &Path, project_id: i64) -> Option<Value> {
    read_json_file(&audiobook_dir(folder, project_id).join("audiobook.json"))
}

pub fn read_unit_file(folder: &Path, project_id: i64, unit_id: &str) -> Option<Value> {
    let path = audiobook_dir(folder, project_id)
        .join("units")
        .join(format!("{unit_id}.json"));
    read_json_file(&path)
}

pub fn scratch_clips(folder: &Path, project_id: i64) -> Vec<String> {
    let Ok(entries) = fs::read_dir(audiobook_dir(folder, project_id).join("audio")) else {
        return Vec::new();
    };
    entries
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .filter(|name| name.starts_with(".clip-"))
        .collect()
}

pub fn scripted_audiobook(host: &CommandHost) -> AudioBook {
    let (project_id, chapters) = project_with_chapters(host, &["One"]);
    let unit_id = chapters[0].clone();
    let blocks = json!([
        block_json(NARRATION_ID, "narration", NARRATION_TEXT, ""),
        block_json(DIALOGUE_ID, "dialogue", DIALOGUE_TEXT, SPEAKER),
    ]);
    create_script(
        host,
        project_id,
        audiobook_script(vec![chapter_unit(&unit_id, blocks)]),
    );
    let voice_id = id_of(&create_voice(host, "Narrator"));
    AudioBook {
        project_id,
        unit_id,
        voice_id,
    }
}

pub fn segment_path(folder: &Path, project_id: i64, unit_id: &str, block_id: &str) -> PathBuf {
    audiobook_dir(folder, project_id)
        .join("audio")
        .join(unit_id)
        .join(format!("{block_id}.wav"))
}

pub fn segment_request(text: &str, speaker: &str, voice: i64) -> SegmentRequest {
    SegmentRequest {
        text: text.to_string(),
        speaker: Some(speaker.to_string()),
        voice,
        speed: 1.0,
        paren: String::new(),
    }
}

pub fn speaker_for(host: &CommandHost, synthesizer: &Arc<FakeSynthesizer>) -> LibrarySpeaker {
    let app: AppHandle<MockRuntime> = host.handle();
    let session = app.state::<WorkspaceSessions>().of(CALLER_LABEL);
    let library = app.state::<LibraryService>().open(&session).unwrap();
    LibrarySpeaker::new(library, synthesizer.clone())
}

pub fn srt_path(folder: &Path, project_id: i64, unit_id: &str, block_id: &str) -> PathBuf {
    segment_path(folder, project_id, unit_id, block_id).with_extension("srt")
}

fn read_json_file(path: &Path) -> Option<Value> {
    fs::read(path)
        .ok()
        .map(|bytes| serde_json::from_slice(&bytes).unwrap())
}
