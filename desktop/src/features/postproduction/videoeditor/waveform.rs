use crate::features::postproduction::videoeditor::files::EncoderFiles;
use crate::features::postproduction::videoeditor::models::EncoderWaveform;
use crate::features::postproduction::videoeditor::peaks::cache_key;
use crate::features::postproduction::videoeditor::peaks::decode_pcm;
use crate::features::postproduction::videoeditor::peaks::pcm_magnitude;
use std::path::Path;

pub const WAVEFORM_RATE: u32 = 100;
const DECODE_RATE: u32 = 8000;
const BUCKET_SAMPLES: usize = (DECODE_RATE / WAVEFORM_RATE) as usize;
const BUCKET_BYTES: usize = BUCKET_SAMPLES * 2;
const LEVEL_MAX: u32 = 255;

pub fn from_pcm(bytes: &[u8]) -> Vec<u8> {
    let magnitudes: Vec<u16> = bytes.chunks(BUCKET_BYTES).map(bucket_magnitude).collect();
    let top = u32::from(magnitudes.iter().copied().max().unwrap_or(0));
    if top == 0 {
        return vec![0; magnitudes.len()];
    }
    magnitudes
        .into_iter()
        .map(|magnitude| level_of(u32::from(magnitude), top))
        .collect()
}

pub fn resolve(files: &EncoderFiles, file: Option<&Path>) -> EncoderWaveform {
    let Some(file) = file else {
        return EncoderWaveform::empty(WAVEFORM_RATE);
    };
    let key = cache_key(file);
    if let Some(cached) = files
        .read_waveform(&key)
        .filter(|waveform| waveform.rate == WAVEFORM_RATE)
    {
        return cached;
    }
    let Ok(bytes) = decode_pcm(file, DECODE_RATE) else {
        return EncoderWaveform::empty(WAVEFORM_RATE);
    };
    let waveform = EncoderWaveform {
        rate: WAVEFORM_RATE,
        peaks: from_pcm(&bytes),
    };
    let _ = files.write_waveform(&key, &waveform);
    waveform
}

fn bucket_magnitude(bucket: &[u8]) -> u16 {
    bucket
        .as_chunks::<2>()
        .0
        .iter()
        .map(pcm_magnitude)
        .max()
        .unwrap_or(0)
}

fn level_of(magnitude: u32, top: u32) -> u8 {
    let scaled = (magnitude * LEVEL_MAX + top / 2) / top;
    scaled.min(LEVEL_MAX) as u8
}
