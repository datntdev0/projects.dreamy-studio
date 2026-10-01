use crate::shared::ffmpeg;
use sha2::Digest;
use sha2::Sha256;
use std::ffi::OsString;
use std::fs;
use std::path::Path;
use std::time::UNIX_EPOCH;

pub const PEAK_COUNT: usize = 600;
const DECODE_RATE: &str = "2000";
const PCM_SCALE: f32 = 32768.0;
const KEY_LENGTH: usize = 16;
const DECIMALS: f32 = 1000.0;

pub fn from_levels(levels: &[u8]) -> Vec<f32> {
    let values: Vec<f32> = levels
        .iter()
        .map(|level| f32::from(*level) / 255.0)
        .collect();
    rounded(pooled(&values))
}

pub fn from_samples(samples: &[f32], channels: usize) -> Vec<f32> {
    let width = channels.max(1);
    let frames = samples.len() / width;
    let count = PEAK_COUNT.min(frames);
    let mut peaks = Vec::with_capacity(count);
    for index in 0..count {
        let start = index * frames / count;
        let end = ((index + 1) * frames / count).max(start + 1);
        let window = &samples[start * width..end * width];
        peaks.push(window.iter().map(|sample| sample.abs()).fold(0.0, f32::max));
    }
    rounded(normalized(peaks))
}

pub fn decode(path: &Path) -> Result<Vec<f32>, String> {
    let bytes = ffmpeg::capture(&decode_args(path))?;
    let values: Vec<f32> = bytes
        .as_chunks::<2>()
        .0
        .iter()
        .map(|pair| f32::from(i16::from_le_bytes(*pair)).abs() / PCM_SCALE)
        .collect();
    if values.is_empty() {
        return Err("no audio to analyze".to_string());
    }
    Ok(rounded(normalized(pooled(&values))))
}

pub fn cache_key(path: &Path) -> String {
    let mut hasher = Sha256::new();
    hasher.update(path.to_string_lossy().as_bytes());
    if let Ok(meta) = fs::metadata(path) {
        hasher.update(meta.len().to_le_bytes());
        let modified = meta
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |elapsed| elapsed.as_nanos());
        hasher.update(modified.to_le_bytes());
    }
    let digest = format!("{:x}", hasher.finalize());
    digest[..KEY_LENGTH].to_string()
}

fn decode_args(path: &Path) -> Vec<OsString> {
    let mut args: Vec<OsString> = ["-v", "error", "-nostdin", "-i"]
        .iter()
        .map(OsString::from)
        .collect();
    args.push(path.as_os_str().to_os_string());
    args.extend(
        [
            "-vn",
            "-ac",
            "1",
            "-ar",
            DECODE_RATE,
            "-f",
            "s16le",
            "pipe:1",
        ]
        .iter()
        .map(OsString::from),
    );
    args
}

fn pooled(values: &[f32]) -> Vec<f32> {
    if values.len() <= PEAK_COUNT {
        return values.to_vec();
    }
    (0..PEAK_COUNT)
        .map(|index| {
            let start = index * values.len() / PEAK_COUNT;
            let end = ((index + 1) * values.len() / PEAK_COUNT).max(start + 1);
            values[start..end].iter().copied().fold(0.0, f32::max)
        })
        .collect()
}

fn normalized(values: Vec<f32>) -> Vec<f32> {
    let top = values.iter().copied().fold(0.0, f32::max);
    if top <= 0.0 {
        return values;
    }
    values.into_iter().map(|value| value / top).collect()
}

fn rounded(values: Vec<f32>) -> Vec<f32> {
    values
        .into_iter()
        .map(|value| (value.clamp(0.0, 1.0) * DECIMALS).round() / DECIMALS)
        .collect()
}
