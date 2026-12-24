use crate::models::error::Error;
use crate::models::error::error_codes;
use serde::Deserialize;
use serde::Serialize;

fn deserialize_optional_collection_id<'de, D>(
    deserializer: D,
) -> Result<Option<Option<i64>>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Option::<i64>::deserialize(deserializer).map(Some)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LibraryKind {
    Image,
    Sound,
    Video,
    Prompt,
    Voice,
}

impl LibraryKind {
    pub const ALL: [Self; 5] = [
        Self::Image,
        Self::Sound,
        Self::Video,
        Self::Prompt,
        Self::Voice,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Image => "image",
            Self::Sound => "sound",
            Self::Video => "video",
            Self::Prompt => "prompt",
            Self::Voice => "voice",
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct KindCounts {
    pub image: i64,
    pub sound: i64,
    pub video: i64,
    pub prompt: i64,
    pub voice: i64,
}

impl KindCounts {
    pub fn get_mut(&mut self, kind: LibraryKind) -> &mut i64 {
        match kind {
            LibraryKind::Image => &mut self.image,
            LibraryKind::Sound => &mut self.sound,
            LibraryKind::Video => &mut self.video,
            LibraryKind::Prompt => &mut self.prompt,
            LibraryKind::Voice => &mut self.voice,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryCollection {
    pub id: i64,
    pub name: String,
    pub description: String,
    pub created_at: String,
    pub updated_at: String,
    pub counts: KindCounts,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionInput {
    pub name: String,
    #[serde(default)]
    pub description: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionPatch {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryTag {
    pub tag: String,
    pub counts: KindCounts,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct LibrarySummary {
    pub assets: KindCounts,
    pub unfiled: KindCounts,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AssetRights {
    Own,
    Licensed,
    Free,
    Other,
}

impl AssetRights {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Own => "own",
            Self::Licensed => "licensed",
            Self::Free => "free",
            Self::Other => "other",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "own" => Some(Self::Own),
            "licensed" => Some(Self::Licensed),
            "free" => Some(Self::Free),
            "other" => Some(Self::Other),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryImage {
    pub id: i64,
    pub name: String,
    pub ext: String,
    pub size: i64,
    pub width: u32,
    pub height: u32,
    pub rights: AssetRights,
    pub origin: String,
    pub collection_id: Option<i64>,
    pub tags: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetUploadInput {
    pub collection_id: Option<i64>,
    pub tags: Vec<String>,
    pub rights: AssetRights,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetPatch {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub rights: Option<AssetRights>,
    #[serde(default, deserialize_with = "deserialize_optional_collection_id")]
    pub collection_id: Option<Option<i64>>,
    #[serde(default)]
    pub tags: Option<Vec<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetCheck {
    pub path: String,
    pub name: String,
    pub size: i64,
    pub status: AssetCheckStatus,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub code: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AssetCheckStatus {
    Ok,
    Warn,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibrarySound {
    pub id: i64,
    pub name: String,
    pub ext: String,
    pub size: i64,
    pub duration_ms: i64,
    pub sample_rate: u32,
    pub channels: u32,
    pub overview: [u8; 32],
    pub rights: AssetRights,
    pub origin: String,
    pub collection_id: Option<i64>,
    pub tags: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryVideo {
    pub id: i64,
    pub name: String,
    pub ext: String,
    pub size: i64,
    pub duration_ms: i64,
    pub width: u32,
    pub height: u32,
    pub fps: Option<f64>,
    pub rights: AssetRights,
    pub origin: String,
    pub collection_id: Option<i64>,
    pub tags: Vec<String>,
    pub has_poster: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PromptKind {
    Image,
    Video,
    Voice,
    General,
}

impl PromptKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Image => "image",
            Self::Video => "video",
            Self::Voice => "voice",
            Self::General => "general",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "image" => Some(Self::Image),
            "video" => Some(Self::Video),
            "voice" => Some(Self::Voice),
            "general" => Some(Self::General),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryPrompt {
    pub id: i64,
    pub name: String,
    pub kind: PromptKind,
    pub text: String,
    pub size: i64,
    pub rights: AssetRights,
    pub origin: String,
    pub collection_id: Option<i64>,
    pub tags: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptCreateInput {
    pub name: String,
    pub kind: PromptKind,
    pub text: String,
    #[serde(default)]
    pub collection_id: Option<i64>,
    pub tags: Vec<String>,
    pub rights: AssetRights,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptPatch {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub kind: Option<PromptKind>,
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default)]
    pub rights: Option<AssetRights>,
    #[serde(default, deserialize_with = "deserialize_optional_collection_id")]
    pub collection_id: Option<Option<i64>>,
    #[serde(default)]
    pub tags: Option<Vec<String>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum VoiceSource {
    Preset,
    Clone,
}

impl VoiceSource {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Preset => "preset",
            Self::Clone => "clone",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "preset" => Some(Self::Preset),
            "clone" => Some(Self::Clone),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum VoiceEngineKind {
    Local,
    Cloud,
}

impl VoiceEngineKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Local => "local",
            Self::Cloud => "cloud",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "local" => Some(Self::Local),
            "cloud" => Some(Self::Cloud),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum VoiceGender {
    Female,
    Male,
    Neutral,
}

impl VoiceGender {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Female => "female",
            Self::Male => "male",
            Self::Neutral => "neutral",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "female" => Some(Self::Female),
            "male" => Some(Self::Male),
            "neutral" => Some(Self::Neutral),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum VoiceReference {
    Sound {
        #[serde(rename = "soundId")]
        sound_id: i64,
    },
    File {
        path: String,
        name: String,
    },
    Recording {
        data: String,
        mime: String,
        #[serde(rename = "durationMs")]
        duration_ms: i64,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceInput {
    pub name: String,
    pub engine: String,
    pub engine_kind: VoiceEngineKind,
    pub source: VoiceSource,
    pub language: String,
    pub gender: VoiceGender,
    #[serde(default)]
    pub preset: Option<String>,
    #[serde(default)]
    pub reference: Option<VoiceReference>,
    #[serde(default)]
    pub reference_text: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoicePatch {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub sample_text: Option<String>,
    #[serde(default)]
    pub reference_text: Option<String>,
    #[serde(default)]
    pub rights: Option<AssetRights>,
    #[serde(default, deserialize_with = "deserialize_optional_collection_id")]
    pub collection_id: Option<Option<i64>>,
    #[serde(default)]
    pub tags: Option<Vec<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryVoice {
    pub id: i64,
    pub name: String,
    pub engine: String,
    pub engine_kind: VoiceEngineKind,
    pub source: VoiceSource,
    pub language: String,
    pub gender: VoiceGender,
    pub preset: Option<String>,
    pub reference_kind: Option<String>,
    pub reference_sound_id: Option<i64>,
    pub reference_name: String,
    pub reference_text: String,
    pub sample_text: String,
    pub rights: AssetRights,
    pub collection_id: Option<i64>,
    pub tags: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PronunciationScope {
    Global,
    Voices,
}

impl PronunciationScope {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Global => "global",
            Self::Voices => "voices",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "global" => Some(Self::Global),
            "voices" => Some(Self::Voices),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryPronunciation {
    pub id: i64,
    pub term: String,
    pub pronunciation: String,
    pub note: String,
    pub case_sensitive: bool,
    pub enabled: bool,
    pub scope: PronunciationScope,
    pub voice_ids: Vec<i64>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PronunciationInput {
    pub term: String,
    pub pronunciation: String,
    #[serde(default)]
    pub note: String,
    pub case_sensitive: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PronunciationPatch {
    #[serde(default)]
    pub term: Option<String>,
    #[serde(default)]
    pub pronunciation: Option<String>,
    #[serde(default)]
    pub note: Option<String>,
    #[serde(default)]
    pub case_sensitive: Option<bool>,
    #[serde(default)]
    pub enabled: Option<bool>,
    #[serde(default)]
    pub scope: Option<PronunciationScope>,
    #[serde(default)]
    pub voice_ids: Option<Vec<i64>>,
}

error_codes! {
    pub enum LibraryErrorCode {
        CollectionNotFound => "collection_not_found",
        CollectionExists => "collection_exists",
        TagExists => "tag_exists",
        TagNotFound => "tag_not_found",
        InvalidTag => "invalid_tag",
        ImageNotFound => "image_not_found",
        ImageUnsupported => "image_unsupported",
        ImageTooLarge => "image_too_large",
        ImageUnreadable => "image_unreadable",
        SoundNotFound => "sound_not_found",
        SoundUnsupported => "sound_unsupported",
        SoundTooLarge => "sound_too_large",
        SoundUnreadable => "sound_unreadable",
        VideoNotFound => "video_not_found",
        VideoUnsupported => "video_unsupported",
        VideoTooLarge => "video_too_large",
        VideoUnreadable => "video_unreadable",
        PromptNotFound => "prompt_not_found",
        PromptTooLarge => "prompt_too_large",
        PromptUnreadable => "prompt_unreadable",
        PromptEmpty => "prompt_empty",
        PromptNameInvalid => "prompt_name_invalid",
        PronunciationNotFound => "pronunciation_not_found",
        PronunciationInvalid => "pronunciation_invalid",
        VoiceNotFound => "voice_not_found",
        VoiceInvalid => "voice_invalid",
        VoiceReferenceInvalid => "voice_reference_invalid",
        VoiceEngineUnavailable => "voice_engine_unavailable",
        VoiceBackendOffline => "voice_backend_offline",
        VoiceSynthesisFailed => "voice_synthesis_failed",
        TagLimit => "tag_limit",
    }
}

pub type LibraryError = Error<LibraryErrorCode>;
pub type LibraryResult<T> = Result<T, LibraryError>;
