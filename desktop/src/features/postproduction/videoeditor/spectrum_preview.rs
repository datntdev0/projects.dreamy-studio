use crate::features::postproduction::videoeditor::models::EncoderSpectrumFrameRequest;
use crate::features::postproduction::videoeditor::rules::sanitize_spectrum;
use crate::features::postproduction::videoeditor::service::EncoderWorkspace;
use crate::features::postproduction::videoeditor::spectrum::SPECTRUM_RATE;
use crate::features::postproduction::videoeditor::spectrum::cached_pcm;
use crate::features::postproduction::videoeditor::spectrum::levels;
use crate::features::postproduction::videoeditor::spectrum_draw::draw;
use crate::models::error::AppError;
use crate::models::error::AppErrorCode;
use crate::models::error::AppResult;
use image::ExtendedColorType;
use image::ImageEncoder;
use image::codecs::png::PngEncoder;
use std::path::PathBuf;
use std::sync::Mutex;

const MIN_SIDE: u32 = 2;
const MAX_WIDTH: u32 = 1920;
const MAX_HEIGHT: u32 = 1080;
const PATH_CACHE_MAX: usize = 8;

type PathCache = Vec<((i64, String), PathBuf)>;

static PATH_CACHE: Mutex<PathCache> = Mutex::new(Vec::new());

pub fn spectrum_frame(
    workspace: &EncoderWorkspace,
    project_id: i64,
    mut request: EncoderSpectrumFrameRequest,
) -> AppResult<Vec<u8>> {
    sanitize_spectrum(&mut request.spectrum);
    let spectrum = &request.spectrum;
    let width = request.width.clamp(MIN_SIDE, MAX_WIDTH);
    let height = request.height.clamp(MIN_SIDE, MAX_HEIGHT);
    let scale = height as f32 / request.reference_height.max(1) as f32;
    let file = match request.media_id.as_deref() {
        Some(media_id) => media_path(workspace, project_id, media_id)?,
        None => None,
    };
    let pcm = file.and_then(|path| cached_pcm(&path).ok());
    let values = pcm.map_or_else(
        || vec![0.0; spectrum.bands as usize],
        |pcm| {
            let center_ms = request.media_ms + spectrum.offset_ms;
            levels(
                &pcm,
                SPECTRUM_RATE,
                center_ms,
                spectrum,
                request.gain.max(0.0),
            )
        },
    );
    let pixels = draw(&values, spectrum, width, height, scale);
    encode_png(&pixels, width, height)
}

fn media_path(
    workspace: &EncoderWorkspace,
    project_id: i64,
    media_id: &str,
) -> AppResult<Option<PathBuf>> {
    let key = (project_id, media_id.to_string());
    if let Some(path) = cached_path(&key) {
        return Ok(Some(path));
    }
    let resolved = workspace.resolve_media(project_id, std::slice::from_ref(&key.1))?;
    let path = resolved
        .get(media_id)
        .filter(|item| !item.media.missing)
        .and_then(|item| item.file.clone());
    if let Some(path) = &path {
        store_path(key, path.clone());
    }
    Ok(path)
}

fn cached_path(key: &(i64, String)) -> Option<PathBuf> {
    let cache = PATH_CACHE
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    cache
        .iter()
        .find(|(cached, path)| cached == key && path.is_file())
        .map(|(_, path)| path.clone())
}

fn store_path(key: (i64, String), path: PathBuf) {
    let mut cache = PATH_CACHE
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    cache.retain(|(cached, _)| *cached != key);
    cache.push((key, path));
    let excess = cache.len().saturating_sub(PATH_CACHE_MAX);
    cache.drain(..excess);
}

fn encode_png(pixels: &[u8], width: u32, height: u32) -> AppResult<Vec<u8>> {
    let mut bytes = Vec::new();
    PngEncoder::new(&mut bytes)
        .write_image(pixels, width, height, ExtendedColorType::Rgba8)
        .map_err(|error| AppError::new(AppErrorCode::Io, error.to_string()))?;
    Ok(bytes)
}
