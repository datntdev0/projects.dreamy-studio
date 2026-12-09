use serde::Deserialize;
use serde::Serialize;

pub const ENCODER_SCHEMA: u32 = 1;
pub const RENDERS_SCHEMA: u32 = 1;
pub const ENCODER_MODULE: &str = "video";

fn schema_default() -> u32 {
    ENCODER_SCHEMA
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EncoderMediaKind {
    Video,
    Image,
    Audio,
    Title,
    Spectrum,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EncoderMediaSource {
    Storyboard,
    Canvas,
    Audiobook,
    Library,
    Import,
    Title,
    Effect,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncoderMedia {
    pub id: String,
    pub kind: EncoderMediaKind,
    pub source: EncoderMediaSource,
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
    pub missing: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncoderWaveform {
    pub rate: u32,
    pub peaks: Vec<u8>,
}

impl EncoderWaveform {
    pub fn empty(rate: u32) -> Self {
        Self {
            rate,
            peaks: Vec::new(),
        }
    }
}

impl EncoderMedia {
    pub fn new(
        id: String,
        kind: EncoderMediaKind,
        source: EncoderMediaSource,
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
            missing: false,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EncoderUnit {
    pub id: String,
    pub no: i64,
    pub title: String,
    pub frames: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncoderAssembleRequest {
    pub unit_id: String,
    #[serde(default)]
    pub narration_media_id: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EncoderTrackKind {
    Video,
    Audio,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncoderTrack {
    pub id: String,
    pub kind: EncoderTrackKind,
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
pub enum EncoderTransition {
    Cut,
    Fade,
    Dissolve,
    Wipe,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum EncoderMotion {
    None,
    ZoomIn,
    ZoomOut,
    PanLeft,
    PanRight,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EncoderFit {
    #[default]
    Cover,
    Contain,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EncoderSpectrumDisplay {
    #[default]
    Digital,
    Lines,
    Dots,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EncoderSpectrumSide {
    #[default]
    A,
    B,
    Both,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncoderSpectrum {
    pub track_id: String,
    pub start_x: f64,
    pub start_y: f64,
    pub end_x: f64,
    pub end_y: f64,
    pub polar: bool,
    pub start_hz: f64,
    pub end_hz: f64,
    pub bands: u32,
    pub max_height: f64,
    pub duration_ms: f64,
    pub offset_ms: f64,
    pub thickness: f64,
    pub softness: f64,
    pub inside_color: String,
    pub outside_color: String,
    pub blend: bool,
    pub hue_shift: f64,
    pub dynamic_hue: bool,
    pub symmetry: bool,
    pub display: EncoderSpectrumDisplay,
    pub side: EncoderSpectrumSide,
    pub averaging: bool,
    pub composite: bool,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncoderSpectrumFrameRequest {
    pub media_id: Option<String>,
    pub media_ms: f64,
    pub gain: f64,
    pub spectrum: EncoderSpectrum,
    pub width: u32,
    pub height: u32,
    pub reference_height: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncoderClip {
    pub id: String,
    pub track_id: String,
    pub media_id: String,
    pub start_ms: i64,
    pub in_ms: i64,
    pub duration_ms: i64,
    pub volume: f64,
    pub opacity: f64,
    pub scale: f64,
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub y: f64,
    #[serde(default)]
    pub fit: EncoderFit,
    pub motion: EncoderMotion,
    pub transition: EncoderTransition,
    pub transition_ms: i64,
    #[serde(default)]
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub spectrum: Option<EncoderSpectrum>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncoderSequence {
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    pub sample_rate: u32,
}

impl Default for EncoderSequence {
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
pub struct EncoderTimeline {
    pub sequence: EncoderSequence,
    #[serde(default)]
    pub media: Vec<EncoderMedia>,
    pub tracks: Vec<EncoderTrack>,
    pub clips: Vec<EncoderClip>,
    #[serde(default)]
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncoderFile {
    #[serde(default = "schema_default")]
    pub schema: u32,
    pub sequence: EncoderSequence,
    pub tracks: Vec<EncoderTrack>,
    pub clips: Vec<EncoderClip>,
    #[serde(default)]
    pub updated_at: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EncoderContainer {
    Mp4,
    Mov,
    Webm,
    Wav,
    M4a,
    Mp3,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EncoderVideoCodec {
    H264,
    H265,
    Prores,
    Vp9,
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EncoderAudioCodec {
    Aac,
    Opus,
    Pcm,
    Mp3,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EncoderRateMode {
    Crf,
    Vbr,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EncoderRange {
    All,
    Marks,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EncoderBackend {
    Cpu,
    Nvenc,
    Qsv,
    Amf,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EncoderAcceleration {
    #[default]
    Auto,
    Cpu,
    Nvenc,
    Qsv,
    Amf,
}

impl EncoderAcceleration {
    pub fn backend(self) -> Option<EncoderBackend> {
        match self {
            Self::Auto => None,
            Self::Cpu => Some(EncoderBackend::Cpu),
            Self::Nvenc => Some(EncoderBackend::Nvenc),
            Self::Qsv => Some(EncoderBackend::Qsv),
            Self::Amf => Some(EncoderBackend::Amf),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EncoderHardware {
    pub id: EncoderBackend,
    pub label: String,
    pub codecs: Vec<EncoderVideoCodec>,
    pub available: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncoderExportSettings {
    pub preset_id: String,
    pub file_name: String,
    pub container: EncoderContainer,
    pub video_codec: EncoderVideoCodec,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    pub rate_mode: EncoderRateMode,
    pub crf: u32,
    pub bitrate_kbps: u32,
    pub audio_codec: EncoderAudioCodec,
    pub audio_kbps: u32,
    pub loudness: f64,
    pub range: EncoderRange,
    pub range_in_ms: i64,
    pub range_out_ms: i64,
    pub burn_subtitles: bool,
    pub sidecar_subtitles: bool,
    #[serde(default)]
    pub acceleration: EncoderAcceleration,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EncoderRenderStatus {
    #[default]
    Queued,
    Running,
    Done,
    Failed,
    Cancelled,
}

impl EncoderRenderStatus {
    pub fn is_active(self) -> bool {
        matches!(self, Self::Queued | Self::Running)
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct EncoderRender {
    pub id: i64,
    pub file_name: String,
    pub preset_id: String,
    pub summary: String,
    pub status: EncoderRenderStatus,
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
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderJobFile {
    pub settings: EncoderExportSettings,
    pub timeline: EncoderFile,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RendersFile {
    #[serde(default = "schema_default")]
    pub schema: u32,
    #[serde(default)]
    pub renders: Vec<EncoderRender>,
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
