use crate::features::postproduction::exporter::exports::is_audio_only;
use crate::features::postproduction::exporter::models::ExportSettings;
use crate::features::postproduction::exporter::models::ExporterAcceleration;
use crate::features::postproduction::exporter::models::ExporterBackend;
use crate::features::postproduction::exporter::models::ExporterHardware;
use crate::features::postproduction::exporter::models::ExporterVideoCodec;
use crate::models::error::AppError;
use crate::models::error::AppResult;

pub const GPU_BACKENDS: [ExporterBackend; 3] = [
    ExporterBackend::Nvenc,
    ExporterBackend::Qsv,
    ExporterBackend::Amf,
];

const FALLBACK_PERCENT: u8 = 2;
const DEVICE_HINTS: [&str; 9] = [
    "encoder", "device", "driver", "nvenc", "qsv", "amf", "cuda", "mfx", "hardware",
];

pub fn encoder_name(backend: ExporterBackend, codec: ExporterVideoCodec) -> Option<&'static str> {
    match (backend, codec) {
        (_, ExporterVideoCodec::None) => None,
        (ExporterBackend::Nvenc, ExporterVideoCodec::H264) => Some("h264_nvenc"),
        (ExporterBackend::Nvenc, ExporterVideoCodec::H265) => Some("hevc_nvenc"),
        (ExporterBackend::Qsv, ExporterVideoCodec::H264) => Some("h264_qsv"),
        (ExporterBackend::Qsv, ExporterVideoCodec::H265) => Some("hevc_qsv"),
        (ExporterBackend::Amf, ExporterVideoCodec::H264) => Some("h264_amf"),
        (ExporterBackend::Amf, ExporterVideoCodec::H265) => Some("hevc_amf"),
        (_, ExporterVideoCodec::H264) => Some("libx264"),
        (_, ExporterVideoCodec::H265) => Some("libx265"),
        (_, ExporterVideoCodec::Prores) => Some("prores_ks"),
        (_, ExporterVideoCodec::Vp9) => Some("libvpx-vp9"),
    }
}

pub fn backend_label(backend: ExporterBackend) -> &'static str {
    match backend {
        ExporterBackend::Cpu => "CPU (software)",
        ExporterBackend::Nvenc => "NVIDIA NVENC",
        ExporterBackend::Qsv => "Intel Quick Sync",
        ExporterBackend::Amf => "AMD AMF",
    }
}

pub fn backend_family(backend: ExporterBackend) -> Option<&'static str> {
    match backend {
        ExporterBackend::Cpu => None,
        ExporterBackend::Nvenc => Some("NVENC"),
        ExporterBackend::Qsv => Some("QSV"),
        ExporterBackend::Amf => Some("AMF"),
    }
}

pub fn supports_hardware(codec: ExporterVideoCodec) -> bool {
    matches!(codec, ExporterVideoCodec::H264 | ExporterVideoCodec::H265)
}

fn is_ready(
    hardware: &[ExporterHardware],
    backend: ExporterBackend,
    codec: ExporterVideoCodec,
) -> bool {
    hardware
        .iter()
        .any(|item| item.id == backend && item.available && item.codecs.contains(&codec))
}

fn auto_backend(hardware: &[ExporterHardware], codec: ExporterVideoCodec) -> ExporterBackend {
    GPU_BACKENDS
        .into_iter()
        .find(|backend| is_ready(hardware, *backend, codec))
        .unwrap_or(ExporterBackend::Cpu)
}

pub fn resolve_backend(
    settings: &ExportSettings,
    hardware: &[ExporterHardware],
) -> AppResult<ExporterBackend> {
    let codec = settings.video_codec;
    if is_audio_only(settings) || !supports_hardware(codec) {
        return Ok(ExporterBackend::Cpu);
    }
    match settings.acceleration {
        ExporterAcceleration::Auto => Ok(auto_backend(hardware, codec)),
        wanted => {
            let backend = wanted.backend().unwrap_or(ExporterBackend::Cpu);
            if backend == ExporterBackend::Cpu || is_ready(hardware, backend, codec) {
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

pub fn should_fall_back(backend: ExporterBackend, percent: u8, detail: &str) -> bool {
    if backend == ExporterBackend::Cpu {
        return false;
    }
    let lowered = detail.to_lowercase();
    percent < FALLBACK_PERCENT || DEVICE_HINTS.iter().any(|hint| lowered.contains(hint))
}

pub fn used_encoder(settings: &ExportSettings, backend: ExporterBackend) -> Option<String> {
    if is_audio_only(settings) {
        return None;
    }
    encoder_name(backend, settings.video_codec).map(str::to_string)
}
