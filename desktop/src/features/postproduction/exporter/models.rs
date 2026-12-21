use serde::Deserialize;
use serde::Serialize;

pub const EXPORTER_SCHEMA: u32 = 1;
pub const RENDERS_SCHEMA: u32 = 1;
pub const EPISODES_SCHEMA: u32 = 1;
pub const EXPORTER_MODULE: &str = "exporter";
pub const MAIN_EPISODE: &str = "main";
pub const DEFAULT_EPISODE_SIZE: u32 = 10;
pub const NORMAL_SPEED: f64 = 1.0;

fn schema_default() -> u32 {
    EXPORTER_SCHEMA
}

fn normal_speed() -> f64 {
    NORMAL_SPEED
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExporterMediaKind {
    Video,
    Image,
    Audio,
    Title,
    Spectrum,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExporterMediaSource {
    Storybook,
    Canvas,
    Audiobook,
    Library,
    Import,
    Title,
    Effect,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExporterMedia {
    pub id: String,
    pub kind: ExporterMediaKind,
    pub source: ExporterMediaSource,
    #[serde(rename = "ref")]
    pub reference: String,
    pub name: String,
    pub group: String,
    pub unit_id: Option<String>,
    pub duration_ms: i64,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub thumb: Option<String>,
    pub url: Option<String>,
    pub peaks: Option<Vec<f32>>,
    #[serde(default)]
    pub frames: Option<Vec<ExporterFrame>>,
    pub missing: bool,
    #[serde(default)]
    pub has_audio: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExporterFrame {
    pub start_ms: i64,
    pub end_ms: i64,
    pub url: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExporterWaveform {
    pub rate: u32,
    pub peaks: Vec<u8>,
}

impl ExporterWaveform {
    pub fn empty(rate: u32) -> Self {
        Self {
            rate,
            peaks: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExporterSpectrum {
    pub rate: u32,
    pub bands: usize,
    pub levels: String,
}

impl ExporterMedia {
    pub fn new(
        id: String,
        kind: ExporterMediaKind,
        source: ExporterMediaSource,
        reference: String,
        name: String,
    ) -> Self {
        Self {
            id,
            kind,
            source,
            reference,
            name,
            group: String::new(),
            unit_id: None,
            duration_ms: 0,
            width: None,
            height: None,
            thumb: None,
            url: None,
            peaks: None,
            frames: None,
            missing: false,
            has_audio: false,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExporterUnit {
    pub id: String,
    pub no: i64,
    pub title: String,
    pub frames: usize,
    pub chapter_from: Option<i64>,
    pub chapter_to: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExporterAssembleRequest {
    pub segments: Vec<ExporterAssembleSegment>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExporterAssembleSegment {
    pub unit_id: String,
    #[serde(default)]
    pub narration_media_id: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExporterTrackKind {
    Video,
    Audio,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExporterTrack {
    pub id: String,
    pub kind: ExporterTrackKind,
    pub name: String,
    #[serde(default)]
    pub muted: bool,
    #[serde(default)]
    pub locked: bool,
    #[serde(default)]
    pub hidden: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExporterTransition {
    Cut,
    Fade,
    Dissolve,
    Wipe,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ExporterMotion {
    None,
    ZoomIn,
    ZoomOut,
    PanLeft,
    PanRight,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExporterFit {
    #[default]
    Cover,
    Contain,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExporterSpectrumStyle {
    pub track_id: String,
    pub color: String,
    pub accent: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExporterClip {
    pub id: String,
    pub track_id: String,
    pub media_id: String,
    pub start_ms: i64,
    pub in_ms: i64,
    pub duration_ms: i64,
    #[serde(default = "normal_speed")]
    pub speed: f64,
    pub volume: f64,
    pub opacity: f64,
    pub scale: f64,
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub y: f64,
    #[serde(default)]
    pub fit: ExporterFit,
    pub motion: ExporterMotion,
    pub transition: ExporterTransition,
    pub transition_ms: i64,
    #[serde(default)]
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub spectrum: Option<ExporterSpectrumStyle>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExporterSequence {
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    pub sample_rate: u32,
}

impl Default for ExporterSequence {
    fn default() -> Self {
        Self {
            width: 1920,
            height: 1080,
            fps: 24.0,
            sample_rate: 48_000,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExporterTimeline {
    pub sequence: ExporterSequence,
    #[serde(default)]
    pub media: Vec<ExporterMedia>,
    pub tracks: Vec<ExporterTrack>,
    pub clips: Vec<ExporterClip>,
    #[serde(default)]
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExporterFile {
    #[serde(default = "schema_default")]
    pub schema: u32,
    pub sequence: ExporterSequence,
    pub tracks: Vec<ExporterTrack>,
    pub clips: Vec<ExporterClip>,
    #[serde(default)]
    pub updated_at: String,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExporterEpisodeMode {
    #[default]
    Single,
    Auto,
    Manual,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExporterEpisodeBasis {
    #[default]
    Chapter,
    Unit,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ExporterEpisodePlan {
    pub mode: ExporterEpisodeMode,
    pub basis: ExporterEpisodeBasis,
    pub size: u32,
    pub title: String,
}

impl Default for ExporterEpisodePlan {
    fn default() -> Self {
        Self {
            mode: ExporterEpisodeMode::Single,
            basis: ExporterEpisodeBasis::Chapter,
            size: DEFAULT_EPISODE_SIZE,
            title: String::new(),
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ExporterEpisode {
    pub id: String,
    pub no: u32,
    pub title: String,
    pub unit_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct EpisodesFile {
    pub schema: u32,
    pub plan: ExporterEpisodePlan,
    pub episodes: Vec<ExporterEpisode>,
    pub last_id: u32,
    pub updated_at: String,
}

impl Default for EpisodesFile {
    fn default() -> Self {
        Self {
            schema: EPISODES_SCHEMA,
            plan: ExporterEpisodePlan::default(),
            episodes: Vec::new(),
            last_id: 0,
            updated_at: String::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExporterEpisodeSummary {
    pub id: String,
    pub no: u32,
    pub title: String,
    pub unit_ids: Vec<String>,
    pub assembled: bool,
    pub duration_ms: i64,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExporterEpisodeBook {
    pub plan: ExporterEpisodePlan,
    pub episodes: Vec<ExporterEpisodeSummary>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExporterContainer {
    Mp4,
    Mov,
    Webm,
    Wav,
    M4a,
    Mp3,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExporterVideoCodec {
    H264,
    H265,
    Prores,
    Vp9,
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExporterAudioCodec {
    Aac,
    Opus,
    Pcm,
    Mp3,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExporterRateMode {
    Crf,
    Vbr,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExporterRange {
    All,
    Marks,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExporterBackend {
    Cpu,
    Nvenc,
    Qsv,
    Amf,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExporterAcceleration {
    #[default]
    Auto,
    Cpu,
    Nvenc,
    Qsv,
    Amf,
}

impl ExporterAcceleration {
    pub fn backend(self) -> Option<ExporterBackend> {
        match self {
            Self::Auto => None,
            Self::Cpu => Some(ExporterBackend::Cpu),
            Self::Nvenc => Some(ExporterBackend::Nvenc),
            Self::Qsv => Some(ExporterBackend::Qsv),
            Self::Amf => Some(ExporterBackend::Amf),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExporterHardware {
    pub id: ExporterBackend,
    pub label: String,
    pub codecs: Vec<ExporterVideoCodec>,
    pub available: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportSettings {
    pub preset_id: String,
    pub file_name: String,
    pub container: ExporterContainer,
    pub video_codec: ExporterVideoCodec,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    pub rate_mode: ExporterRateMode,
    pub crf: u32,
    pub bitrate_kbps: u32,
    pub audio_codec: ExporterAudioCodec,
    pub audio_kbps: u32,
    pub loudness: f64,
    pub range: ExporterRange,
    pub range_in_ms: i64,
    pub range_out_ms: i64,
    pub sidecar_subtitles: bool,
    #[serde(default)]
    pub acceleration: ExporterAcceleration,
    #[serde(default)]
    pub episode_id: Option<String>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExporterRenderStatus {
    #[default]
    Queued,
    Running,
    Done,
    Failed,
    Cancelled,
}

impl ExporterRenderStatus {
    pub fn is_active(self) -> bool {
        matches!(self, Self::Queued | Self::Running)
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ExporterRender {
    pub id: i64,
    pub file_name: String,
    pub preset_id: String,
    pub summary: String,
    pub status: ExporterRenderStatus,
    pub progress: f64,
    pub eta_sec: i64,
    pub size_bytes: u64,
    pub duration_ms: i64,
    pub created_at: String,
    pub error: Option<String>,
    pub path: Option<String>,
    pub subtitle_path: Option<String>,
    pub video_encoder: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pipeline_id: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub episode_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderJobFile {
    pub settings: ExportSettings,
    pub timeline: ExporterFile,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RendersFile {
    #[serde(default = "schema_default")]
    pub schema: u32,
    #[serde(default)]
    pub renders: Vec<ExporterRender>,
}

impl Default for RendersFile {
    fn default() -> Self {
        Self {
            schema: RENDERS_SCHEMA,
            renders: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NarrationMeta {
    pub signature: String,
    pub duration_ms: i64,
    pub peaks: Vec<f32>,
}
