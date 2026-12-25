use crate::features::backend::monitor::MonitorState;
use crate::infra::backend_client::Health;
use serde::Deserialize;
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ServerStatus {
    Starting,
    Running,
    Stopped,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerView {
    pub status: ServerStatus,
    pub port: Option<u16>,
    pub version: String,
    pub python_version: String,
    pub started_at: Option<String>,
    pub latency_ms: Option<u64>,
    pub checked_at: String,
    pub error: String,
}

impl ServerView {
    pub fn from_state(state: &MonitorState, checked_at: String) -> Self {
        let (status, port, error) = match state {
            MonitorState::Starting => (ServerStatus::Starting, None, String::new()),
            MonitorState::Running(port) => (ServerStatus::Running, Some(*port), String::new()),
            MonitorState::Stopped => (ServerStatus::Stopped, None, String::new()),
            MonitorState::Error(message) => (ServerStatus::Error, None, message.clone()),
        };
        Self {
            status,
            port,
            version: String::new(),
            python_version: String::new(),
            started_at: None,
            latency_ms: None,
            checked_at,
            error,
        }
    }

    pub fn with_health(self, health: Health, latency_ms: u64) -> Self {
        Self {
            version: health.version,
            python_version: health.python_version,
            started_at: health.started_at,
            latency_ms: Some(latency_ms),
            ..self
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DownloadState {
    #[default]
    None,
    Downloading,
    Installed,
    Error,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Download {
    pub state: DownloadState,
    pub received_bytes: u64,
    pub total_bytes: u64,
    pub error: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct GpuView {
    pub found: bool,
    pub name: String,
    pub vram_mb: u64,
    pub driver: String,
    pub compute_capability: String,
    pub cuda_supported: bool,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Device {
    #[default]
    Cpu,
    Cuda,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct SystemView {
    pub gpu: GpuView,
    pub device: Device,
    #[serde(rename = "modelsDir")]
    pub models_dir: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct TtsModel {
    #[serde(flatten)]
    pub download: Download,
    pub id: String,
    pub name: String,
    pub source: String,
    pub languages: Vec<String>,
    pub cloning: bool,
    pub gpu_recommended: bool,
    #[serde(default)]
    pub sources: Vec<String>,
    #[serde(default)]
    pub presets: Vec<VoicePreset>,
    #[serde(default)]
    pub license: String,
    #[serde(default = "commercial_by_default")]
    pub commercial_use: bool,
    pub version: String,
    pub installed_version: String,
}

fn commercial_by_default() -> bool {
    true
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct VoicePreset {
    pub id: String,
    pub name: String,
    pub gender: String,
    pub region: String,
    pub style: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackendView {
    pub server: ServerView,
    pub gpu: GpuView,
    pub device: Device,
    pub models_dir: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteView {
    #[serde(flatten)]
    pub backend: BackendView,
    pub url: String,
    pub key_hint: String,
    pub active: bool,
}

impl RemoteView {
    pub fn disconnected(checked_at: String) -> Self {
        Self {
            backend: BackendView::offline(ServerView::from_state(
                &MonitorState::Stopped,
                checked_at,
            )),
            url: String::new(),
            key_hint: String::new(),
            active: false,
        }
    }
}

impl BackendView {
    pub fn offline(server: ServerView) -> Self {
        Self {
            server,
            gpu: GpuView::default(),
            device: Device::default(),
            models_dir: String::new(),
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SynthesisRequest {
    pub model: String,
    pub text: String,
    pub source: String,
    pub language: String,
    pub gender: String,
    pub preset: String,
    pub reference_path: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub reference_audio: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub reference_name: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub reference_text: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SynthesizedAudio {
    pub bytes: Vec<u8>,
    pub duration_ms: Option<i64>,
    pub cached: bool,
    pub cache_key: Option<String>,
    pub subtitles: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudCheckResult {
    pub ok: bool,
    pub error: String,
    pub checked_at_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudAccountView {
    pub id: String,
    pub connected: bool,
    pub key_hint: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudVoice {
    pub id: String,
    pub name: String,
    pub gender: String,
    pub language: String,
    pub accent: String,
    pub category: String,
    pub description: String,
    pub preview_url: String,
}
