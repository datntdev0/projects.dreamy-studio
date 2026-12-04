use crate::features::backend::service::Synthesizer;
use crate::features::library::models::LibraryError;
use crate::features::library::models::LibraryErrorCode;
use crate::features::library::service::LibraryWorkspace;
use crate::features::library::voices;
use crate::models::error::AppError;
use crate::models::error::AppErrorCode;
use crate::models::error::AppResult;
use std::sync::Arc;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Speech {
    pub wav: Vec<u8>,
    pub subtitles: Option<String>,
    pub source: Option<String>,
}

pub trait SegmentVoice: Send + Sync {
    fn speak(&self, voice_id: i64, text: &str, pause_ms: i64) -> AppResult<Speech>;
}

pub struct LibrarySpeaker {
    library: LibraryWorkspace,
    synthesizer: Arc<dyn Synthesizer>,
}

impl LibrarySpeaker {
    pub fn new(library: LibraryWorkspace, synthesizer: Arc<dyn Synthesizer>) -> Self {
        Self {
            library,
            synthesizer,
        }
    }
}

impl SegmentVoice for LibrarySpeaker {
    fn speak(&self, voice_id: i64, text: &str, pause_ms: i64) -> AppResult<Speech> {
        let (voice, reference) = self
            .library
            .voice_for_synthesis(voice_id)
            .map_err(voice_error)?;
        voices::synthesize(
            self.synthesizer.as_ref(),
            &voice,
            reference.as_deref(),
            text,
            pause_ms,
        )
        .map(|audio| Speech {
            wav: audio.bytes,
            subtitles: audio.subtitles,
            source: audio.cache_key,
        })
        .map_err(voice_error)
    }
}

pub fn voice_error(error: LibraryError) -> AppError {
    let code = match error.code {
        LibraryErrorCode::NoWorkspace => AppErrorCode::NoWorkspace,
        LibraryErrorCode::VoiceNotFound => AppErrorCode::NotFound,
        LibraryErrorCode::VoiceBackendOffline
        | LibraryErrorCode::VoiceEngineUnavailable
        | LibraryErrorCode::VoiceSynthesisFailed => AppErrorCode::BackendFailed,
        LibraryErrorCode::Io => AppErrorCode::Io,
        LibraryErrorCode::Db => AppErrorCode::Db,
        _ => AppErrorCode::InvalidInput,
    };
    AppError::new(code, error.detail)
}
