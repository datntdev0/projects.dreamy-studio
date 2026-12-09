use crate::features::postproduction::videoeditor::exports::is_audio_only;
use crate::features::postproduction::videoeditor::models::EncoderAcceleration;
use crate::features::postproduction::videoeditor::models::EncoderBackend;
use crate::features::postproduction::videoeditor::models::EncoderExportSettings;
use crate::features::postproduction::videoeditor::models::EncoderHardware;
use crate::features::postproduction::videoeditor::models::EncoderVideoCodec;
use crate::models::error::AppError;
use crate::models::error::AppResult;

pub const GPU_BACKENDS: [EncoderBackend; 3] = [
    EncoderBackend::Nvenc,
    EncoderBackend::Qsv,
    EncoderBackend::Amf,
];

const FALLBACK_PERCENT: u8 = 2;
const DEVICE_HINTS: [&str; 9] = [
    "encoder", "device", "driver", "nvenc", "qsv", "amf", "cuda", "mfx", "hardware",
];

pub fn encoder_name(backend: EncoderBackend, codec: EncoderVideoCodec) -> Option<&'static str> {
    match (backend, codec) {
        (_, EncoderVideoCodec::None) => None,
        (EncoderBackend::Nvenc, EncoderVideoCodec::H264) => Some("h264_nvenc"),
        (EncoderBackend::Nvenc, EncoderVideoCodec::H265) => Some("hevc_nvenc"),
        (EncoderBackend::Qsv, EncoderVideoCodec::H264) => Some("h264_qsv"),
        (EncoderBackend::Qsv, EncoderVideoCodec::H265) => Some("hevc_qsv"),
        (EncoderBackend::Amf, EncoderVideoCodec::H264) => Some("h264_amf"),
        (EncoderBackend::Amf, EncoderVideoCodec::H265) => Some("hevc_amf"),
        (_, EncoderVideoCodec::H264) => Some("libx264"),
        (_, EncoderVideoCodec::H265) => Some("libx265"),
        (_, EncoderVideoCodec::Prores) => Some("prores_ks"),
        (_, EncoderVideoCodec::Vp9) => Some("libvpx-vp9"),
    }
}

pub fn backend_label(backend: EncoderBackend) -> &'static str {
    match backend {
        EncoderBackend::Cpu => "CPU (software)",
        EncoderBackend::Nvenc => "NVIDIA NVENC",
        EncoderBackend::Qsv => "Intel Quick Sync",
        EncoderBackend::Amf => "AMD AMF",
    }
}

pub fn backend_family(backend: EncoderBackend) -> Option<&'static str> {
    match backend {
        EncoderBackend::Cpu => None,
        EncoderBackend::Nvenc => Some("NVENC"),
        EncoderBackend::Qsv => Some("QSV"),
        EncoderBackend::Amf => Some("AMF"),
    }
}

pub fn supports_hardware(codec: EncoderVideoCodec) -> bool {
    matches!(codec, EncoderVideoCodec::H264 | EncoderVideoCodec::H265)
}

fn is_ready(
    hardware: &[EncoderHardware],
    backend: EncoderBackend,
    codec: EncoderVideoCodec,
) -> bool {
    hardware
        .iter()
        .any(|item| item.id == backend && item.available && item.codecs.contains(&codec))
}

fn auto_backend(hardware: &[EncoderHardware], codec: EncoderVideoCodec) -> EncoderBackend {
    GPU_BACKENDS
        .into_iter()
        .find(|backend| is_ready(hardware, *backend, codec))
        .unwrap_or(EncoderBackend::Cpu)
}

pub fn resolve_backend(
    settings: &EncoderExportSettings,
    hardware: &[EncoderHardware],
) -> AppResult<EncoderBackend> {
    let codec = settings.video_codec;
    if is_audio_only(settings) || !supports_hardware(codec) {
        return Ok(EncoderBackend::Cpu);
    }
    match settings.acceleration {
        EncoderAcceleration::Auto => Ok(auto_backend(hardware, codec)),
        wanted => {
            let backend = wanted.backend().unwrap_or(EncoderBackend::Cpu);
            if backend == EncoderBackend::Cpu || is_ready(hardware, backend, codec) {
                Ok(backend)
            } else {
                Err(AppError::invalid(format!(
                    "{} is not available for this video codec on this computer",
                    backend_label(backend)
                )))
            }
        }
    }
}

pub fn should_fall_back(backend: EncoderBackend, percent: u8, detail: &str) -> bool {
    if backend == EncoderBackend::Cpu {
        return false;
    }
    let lowered = detail.to_lowercase();
    percent < FALLBACK_PERCENT || DEVICE_HINTS.iter().any(|hint| lowered.contains(hint))
}

pub fn used_encoder(settings: &EncoderExportSettings, backend: EncoderBackend) -> Option<String> {
    if is_audio_only(settings) {
        return None;
    }
    encoder_name(backend, settings.video_codec).map(str::to_string)
}
