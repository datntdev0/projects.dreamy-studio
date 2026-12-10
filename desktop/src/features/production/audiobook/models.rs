use serde::Deserialize;
use serde::Serialize;
use std::collections::BTreeMap;

pub const SPEED_DEFAULT: f64 = 1.0;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SpeakerVoice {
    pub voice: Option<i64>,
    pub speed: f64,
}

impl Default for SpeakerVoice {
    fn default() -> Self {
        Self {
            voice: None,
            speed: SPEED_DEFAULT,
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AudiobookConfig {
    pub voices: BTreeMap<String, SpeakerVoice>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AudioRecord {
    pub text: String,
    pub speaker: Option<String>,
    pub voice: Option<i64>,
    pub speed: f64,
    pub paren: String,
    pub dur: f64,
    pub at: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub source: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct UnitAudioFile {
    pub audio: BTreeMap<String, AudioRecord>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnitAudio {
    pub audio: BTreeMap<String, AudioRecord>,
    pub meta: Option<String>,
}

impl From<UnitAudioFile> for UnitAudio {
    fn from(file: UnitAudioFile) -> Self {
        Self {
            audio: file.audio,
            meta: None,
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Audiobook {
    pub voices: BTreeMap<String, SpeakerVoice>,
    pub units: BTreeMap<String, UnitAudio>,
}

impl Audiobook {
    pub fn unit(&self, unit_id: &str) -> Option<&UnitAudio> {
        self.units.get(unit_id)
    }

    pub fn voicing(&self, speaker: Option<&str>) -> SpeakerVoice {
        speaker
            .and_then(|id| self.voices.get(id))
            .cloned()
            .unwrap_or_default()
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SegmentRequest {
    pub text: String,
    #[serde(default)]
    pub speaker: Option<String>,
    pub voice: i64,
    #[serde(default = "default_speed")]
    pub speed: f64,
    #[serde(default)]
    pub paren: String,
}

fn default_speed() -> f64 {
    SPEED_DEFAULT
}
