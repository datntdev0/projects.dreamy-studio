use crate::features::postproduction::exporter::acceleration::backend_family;
use crate::features::postproduction::exporter::models::EncoderAudioCodec;
use crate::features::postproduction::exporter::models::EncoderBackend;
use crate::features::postproduction::exporter::models::EncoderContainer;
use crate::features::postproduction::exporter::models::EncoderExportSettings;
use crate::features::postproduction::exporter::models::EncoderRange;
use crate::features::postproduction::exporter::models::EncoderRateMode;
use crate::features::postproduction::exporter::models::EncoderVideoCodec;
use crate::features::production::audiobook::subtitles::Cue;
use crate::features::production::audiobook::subtitles::srt_text;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use std::fs;
use std::path::Path;
use std::path::PathBuf;

const MIN_SIDE: u32 = 16;
const MAX_SIDE: u32 = 8192;
const MAX_FPS: f64 = 120.0;
const MAX_CRF: u32 = 63;
const MAX_KBPS: u32 = 1_000_000;
const MIN_LOUDNESS: f64 = -70.0;
const MAX_LOUDNESS: f64 = -5.0;
const SIDECAR_EXTENSION: &str = "srt";
const NAME_MAX: usize = 120;
const REPLACEMENT: char = '_';
const FORBIDDEN: [char; 9] = ['<', '>', ':', '"', '/', '\\', '|', '?', '*'];
const RESERVED: [&str; 8] = ["con", "prn", "aux", "nul", "com1", "com2", "lpt1", "lpt2"];

pub struct ExportOutput {
    pub stem: String,
    pub path: PathBuf,
}

impl ExportOutput {
    pub fn sidecar_path(&self) -> PathBuf {
        self.path
            .with_file_name(format!("{}.{SIDECAR_EXTENSION}", self.stem))
    }
}

impl EncoderContainer {
    pub fn extension(self) -> &'static str {
        match self {
            Self::Mp4 => "mp4",
            Self::Mov => "mov",
            Self::Webm => "webm",
            Self::Wav => "wav",
            Self::M4a => "m4a",
            Self::Mp3 => "mp3",
        }
    }
}

pub fn is_audio_only(settings: &EncoderExportSettings) -> bool {
    settings.video_codec == EncoderVideoCodec::None
        || matches!(
            settings.container,
            EncoderContainer::Wav | EncoderContainer::M4a | EncoderContainer::Mp3
        )
}

pub fn effective_audio_codec(settings: &EncoderExportSettings) -> EncoderAudioCodec {
    let requested = settings.audio_codec;
    match settings.container {
        EncoderContainer::Wav => EncoderAudioCodec::Pcm,
        EncoderContainer::M4a => EncoderAudioCodec::Aac,
        EncoderContainer::Mp3 => EncoderAudioCodec::Mp3,
        EncoderContainer::Webm => EncoderAudioCodec::Opus,
        EncoderContainer::Mp4 if requested == EncoderAudioCodec::Pcm => EncoderAudioCodec::Aac,
        EncoderContainer::Mov
            if !matches!(requested, EncoderAudioCodec::Pcm | EncoderAudioCodec::Aac) =>
        {
            EncoderAudioCodec::Aac
        }
        _ => requested,
    }
}

pub fn render_summary(settings: &EncoderExportSettings, backend: EncoderBackend) -> String {
    let audio = audio_label(settings);
    if is_audio_only(settings) {
        return audio;
    }
    format!(
        "{} · {}×{} · {}fps · {audio}",
        video_label(settings.video_codec, backend),
        settings.width,
        settings.height,
        settings.fps
    )
}

fn video_label(codec: EncoderVideoCodec, backend: EncoderBackend) -> String {
    let name = match codec {
        EncoderVideoCodec::H264 => "H.264",
        EncoderVideoCodec::H265 => "H.265",
        EncoderVideoCodec::Prores => "ProRes 422",
        EncoderVideoCodec::Vp9 => "VP9",
        EncoderVideoCodec::None => "",
    };
    match backend_family(backend) {
        Some(family) => format!("{name} ({family})"),
        None => name.to_string(),
    }
}

fn audio_label(settings: &EncoderExportSettings) -> String {
    let kbps = settings.audio_kbps;
    match effective_audio_codec(settings) {
        EncoderAudioCodec::Aac => format!("AAC {kbps}k"),
        EncoderAudioCodec::Opus => format!("Opus {kbps}k"),
        EncoderAudioCodec::Mp3 => format!("MP3 {kbps}k"),
        EncoderAudioCodec::Pcm => "PCM 24-bit".to_string(),
    }
}

pub fn container_stem_exists(dir: &Path, stem: &str, extension: &str) -> bool {
    [extension, SIDECAR_EXTENSION]
        .iter()
        .any(|extension| dir.join(format!("{stem}.{extension}")).exists())
}

pub fn reserve_export(dir: &Path, file_name: &str, extension: &str) -> AppResult<ExportOutput> {
    fs::create_dir_all(dir)?;
    let wanted = export_stem(file_name)?;
    let stem = (1..)
        .map(|attempt| numbered_stem(&wanted, attempt))
        .find(|stem| !container_stem_exists(dir, stem, extension))
        .unwrap_or(wanted);
    let path = dir.join(format!("{stem}.{extension}"));
    Ok(ExportOutput { stem, path })
}

fn numbered_stem(stem: &str, attempt: u32) -> String {
    if attempt <= 1 {
        stem.to_string()
    } else {
        format!("{stem} ({attempt})")
    }
}

pub fn write_export_sidecar(
    output: &ExportOutput,
    settings: &EncoderExportSettings,
    cues: &[Cue],
) -> AppResult<Option<PathBuf>> {
    if !settings.sidecar_subtitles || cues.is_empty() {
        return Ok(None);
    }
    let path = output.sidecar_path();
    fs::write(&path, srt_text(cues))?;
    Ok(Some(path))
}

pub fn export_stem(file_name: &str) -> AppResult<String> {
    let cleaned: String = file_name
        .trim()
        .chars()
        .map(|ch| {
            if ch.is_control() || FORBIDDEN.contains(&ch) {
                REPLACEMENT
            } else {
                ch
            }
        })
        .take(NAME_MAX)
        .collect();
    let stem = cleaned.trim().trim_end_matches('.').trim().to_string();
    if stem.is_empty() {
        return Err(AppError::invalid("file name must not be empty"));
    }
    if RESERVED.contains(&stem.to_lowercase().as_str()) {
        return Ok(format!("{REPLACEMENT}{stem}"));
    }
    Ok(stem)
}

fn require_dimensions(settings: &EncoderExportSettings) -> AppResult<()> {
    let sides = [settings.width, settings.height];
    let sides_valid = sides
        .iter()
        .all(|side| (MIN_SIDE..=MAX_SIDE).contains(side) && side % 2 == 0);
    if !sides_valid {
        return Err(AppError::invalid("resolution is invalid"));
    }
    if !settings.fps.is_finite() || settings.fps < 1.0 || settings.fps > MAX_FPS {
        return Err(AppError::invalid("frame rate is invalid"));
    }
    Ok(())
}

fn require_codec_fits_container(settings: &EncoderExportSettings) -> AppResult<()> {
    let fits = match settings.container {
        EncoderContainer::Mp4 => matches!(
            settings.video_codec,
            EncoderVideoCodec::H264 | EncoderVideoCodec::H265
        ),
        EncoderContainer::Mov => matches!(
            settings.video_codec,
            EncoderVideoCodec::H264 | EncoderVideoCodec::H265 | EncoderVideoCodec::Prores
        ),
        EncoderContainer::Webm => settings.video_codec == EncoderVideoCodec::Vp9,
        _ => true,
    };
    if fits {
        Ok(())
    } else {
        Err(AppError::invalid("video codec does not fit the container"))
    }
}

fn require_rates(settings: &EncoderExportSettings) -> AppResult<()> {
    if settings.crf > MAX_CRF {
        return Err(AppError::invalid("quality (crf) is invalid"));
    }
    let too_high = settings.bitrate_kbps.max(settings.audio_kbps) > MAX_KBPS;
    let missing = settings.rate_mode == EncoderRateMode::Vbr
        && !is_audio_only(settings)
        && settings.bitrate_kbps == 0;
    if too_high || missing {
        return Err(AppError::invalid("bitrate is invalid"));
    }
    let loudness = settings.loudness;
    if !loudness.is_finite() || !(MIN_LOUDNESS..=MAX_LOUDNESS).contains(&loudness) {
        return Err(AppError::invalid("loudness target is invalid"));
    }
    Ok(())
}

pub fn require_valid_settings(settings: &EncoderExportSettings) -> AppResult<()> {
    export_stem(&settings.file_name)?;
    require_rates(settings)?;
    if !is_audio_only(settings) {
        require_dimensions(settings)?;
        require_codec_fits_container(settings)?;
    }
    let marks_valid = settings.range_in_ms >= 0 && settings.range_out_ms > settings.range_in_ms;
    if settings.range == EncoderRange::Marks && !marks_valid {
        return Err(AppError::invalid("render range is invalid"));
    }
    Ok(())
}
