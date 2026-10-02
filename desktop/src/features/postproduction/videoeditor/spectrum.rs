use crate::features::postproduction::videoeditor::models::EncoderSpectrum;
use crate::features::postproduction::videoeditor::models::EncoderSpectrumDisplay;
use crate::features::postproduction::videoeditor::models::EncoderSpectrumSide;
use crate::features::postproduction::videoeditor::peaks::cache_key;
use crate::features::postproduction::videoeditor::peaks::decode_pcm;
use std::f32::consts::PI;
use std::path::Path;
use std::sync::Arc;
use std::sync::Mutex;

pub const SPECTRUM_RATE: u32 = 44_100;

const PREVIEW_CACHE_MAX: usize = 3;
const MIN_FFT_SIZE: usize = 256;
const PCM_SCALE: f32 = 32768.0;
const FLOOR_DB: f32 = -60.0;
const MIN_MAGNITUDE: f32 = 1e-9;
const AVERAGE_STEPS: [f64; 4] = [0.0, 0.5, 1.0, 1.5];
const MS_PER_SECOND: f64 = 1000.0;

type PcmCache = Vec<(String, Arc<Vec<i16>>)>;

static PREVIEW_CACHE: Mutex<PcmCache> = Mutex::new(Vec::new());

pub fn default_spectrum() -> EncoderSpectrum {
    EncoderSpectrum {
        track_id: String::new(),
        start_x: 10.0,
        start_y: 50.0,
        end_x: 90.0,
        end_y: 50.0,
        polar: false,
        start_hz: 20.0,
        end_hz: 2000.0,
        bands: 64,
        max_height: 200.0,
        duration_ms: 90.0,
        offset_ms: 0.0,
        thickness: 3.0,
        softness: 50.0,
        inside_color: "#ffffff".to_string(),
        outside_color: "#2f80ff".to_string(),
        blend: false,
        hue_shift: 0.0,
        dynamic_hue: false,
        symmetry: false,
        display: EncoderSpectrumDisplay::Digital,
        side: EncoderSpectrumSide::A,
        averaging: false,
        composite: true,
    }
}

pub fn decode(path: &Path) -> Result<Vec<i16>, String> {
    let bytes = decode_pcm(path, SPECTRUM_RATE)?;
    Ok(bytes
        .as_chunks::<2>()
        .0
        .iter()
        .map(|pair| i16::from_le_bytes(*pair))
        .collect())
}

pub fn cached_pcm(path: &Path) -> Result<Arc<Vec<i16>>, String> {
    let key = cache_key(path);
    if let Some(found) = cache_lookup(&key) {
        return Ok(found);
    }
    let pcm = Arc::new(decode(path)?);
    cache_store(key, pcm.clone());
    Ok(pcm)
}

fn cache_lookup(key: &str) -> Option<Arc<Vec<i16>>> {
    let mut cache = PREVIEW_CACHE
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let position = cache.iter().position(|(cached, _)| cached == key)?;
    let entry = cache.remove(position);
    let pcm = entry.1.clone();
    cache.push(entry);
    Some(pcm)
}

fn cache_store(key: String, pcm: Arc<Vec<i16>>) {
    let mut cache = PREVIEW_CACHE
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    cache.retain(|(cached, _)| *cached != key);
    cache.push((key, pcm));
    let excess = cache.len().saturating_sub(PREVIEW_CACHE_MAX);
    cache.drain(..excess);
}

pub fn levels(
    pcm: &[i16],
    rate: u32,
    center_ms: f64,
    spectrum: &EncoderSpectrum,
    gain: f64,
) -> Vec<f32> {
    Analyzer::new(spectrum, rate).levels(pcm, center_ms, gain)
}

pub struct Analyzer {
    rate: u32,
    window: Vec<f32>,
    size: usize,
    twiddles: Vec<(f32, f32)>,
    norm: f32,
    bands: Vec<(f32, f32)>,
    duration_ms: f64,
    averaging: bool,
}

impl Analyzer {
    pub fn new(spectrum: &EncoderSpectrum, rate: u32) -> Self {
        let length =
            ((spectrum.duration_ms * f64::from(rate) / MS_PER_SECOND).round() as usize).max(2);
        let window = hann(length);
        let size = length.next_power_of_two().max(MIN_FFT_SIZE);
        let norm = (window.iter().sum::<f32>() * 0.5).max(MIN_MAGNITUDE);
        Self {
            rate,
            size,
            twiddles: twiddles(size),
            norm,
            bands: band_ranges(spectrum),
            duration_ms: spectrum.duration_ms,
            averaging: spectrum.averaging,
            window,
        }
    }

    pub fn levels(&self, pcm: &[i16], center_ms: f64, gain: f64) -> Vec<f32> {
        if !self.averaging {
            return self.levels_at(pcm, center_ms, gain);
        }
        let mut sum = vec![0.0; self.bands.len()];
        for step in AVERAGE_STEPS {
            let levels = self.levels_at(pcm, center_ms - step * self.duration_ms, gain);
            sum.iter_mut()
                .zip(levels)
                .for_each(|(total, level)| *total += level);
        }
        let count = AVERAGE_STEPS.len() as f32;
        sum.into_iter().map(|total| total / count).collect()
    }

    fn levels_at(&self, pcm: &[i16], center_ms: f64, gain: f64) -> Vec<f32> {
        let magnitudes = self.magnitudes(pcm, center_ms, gain as f32);
        let bin_hz = self.rate as f32 / self.size as f32;
        self.bands
            .iter()
            .map(|band| level_of(band_magnitude(&magnitudes, *band, bin_hz)))
            .collect()
    }

    fn magnitudes(&self, pcm: &[i16], center_ms: f64, gain: f32) -> Vec<f32> {
        let mut real = vec![0.0; self.size];
        let mut imaginary = vec![0.0; self.size];
        let center = (center_ms * f64::from(self.rate) / MS_PER_SECOND).round() as i64;
        let start = center - (self.window.len() / 2) as i64;
        for (index, weight) in self.window.iter().enumerate() {
            real[index] = sample_at(pcm, start + index as i64) * weight;
        }
        fft(&mut real, &mut imaginary, &self.twiddles);
        let scale = gain / self.norm;
        (0..=self.size / 2)
            .map(|bin| real[bin].hypot(imaginary[bin]) * scale)
            .collect()
    }
}

fn sample_at(pcm: &[i16], index: i64) -> f32 {
    usize::try_from(index)
        .ok()
        .and_then(|index| pcm.get(index))
        .map_or(0.0, |sample| f32::from(*sample) / PCM_SCALE)
}

fn hann(length: usize) -> Vec<f32> {
    let span = (length - 1) as f32;
    (0..length)
        .map(|index| 0.5 - 0.5 * (2.0 * PI * index as f32 / span).cos())
        .collect()
}

fn twiddles(size: usize) -> Vec<(f32, f32)> {
    (0..size / 2)
        .map(|index| {
            let angle = -2.0 * std::f64::consts::PI * index as f64 / size as f64;
            (angle.cos() as f32, angle.sin() as f32)
        })
        .collect()
}

fn band_ranges(spectrum: &EncoderSpectrum) -> Vec<(f32, f32)> {
    let count = spectrum.bands.max(1);
    let low = spectrum.start_hz as f32;
    let width = (spectrum.end_hz - spectrum.start_hz) as f32 / count as f32;
    (0..count)
        .map(|index| {
            let from = low + width * index as f32;
            (from, from + width)
        })
        .collect()
}

fn band_magnitude(magnitudes: &[f32], band: (f32, f32), bin_hz: f32) -> f32 {
    let last = magnitudes.len() - 1;
    let first = ((band.0 / bin_hz).ceil() as usize).min(last);
    let end = ((band.1 / bin_hz).floor() as usize).min(last);
    if end >= first {
        return magnitudes[first..=end].iter().copied().fold(0.0, f32::max);
    }
    let position = ((band.0 + band.1) * 0.5 / bin_hz).clamp(0.0, last as f32);
    let lower = position.floor() as usize;
    let upper = (lower + 1).min(last);
    let fraction = position - lower as f32;
    magnitudes[lower] + (magnitudes[upper] - magnitudes[lower]) * fraction
}

fn level_of(magnitude: f32) -> f32 {
    let db = 20.0 * magnitude.max(MIN_MAGNITUDE).log10();
    ((db - FLOOR_DB) / -FLOOR_DB).clamp(0.0, 1.0)
}

fn fft(real: &mut [f32], imaginary: &mut [f32], twiddles: &[(f32, f32)]) {
    let size = real.len();
    reverse_bits(real, imaginary);
    let mut span = 2;
    while span <= size {
        let stride = size / span;
        for start in (0..size).step_by(span) {
            butterflies(real, imaginary, twiddles, start, span, stride);
        }
        span *= 2;
    }
}

fn butterflies(
    real: &mut [f32],
    imaginary: &mut [f32],
    twiddles: &[(f32, f32)],
    start: usize,
    span: usize,
    stride: usize,
) {
    let half = span / 2;
    for offset in 0..half {
        let (cos, sin) = twiddles[offset * stride];
        let (top, bottom) = (start + offset, start + offset + half);
        let product_real = real[bottom] * cos - imaginary[bottom] * sin;
        let product_imaginary = real[bottom] * sin + imaginary[bottom] * cos;
        real[bottom] = real[top] - product_real;
        imaginary[bottom] = imaginary[top] - product_imaginary;
        real[top] += product_real;
        imaginary[top] += product_imaginary;
    }
}

fn reverse_bits(real: &mut [f32], imaginary: &mut [f32]) {
    let size = real.len();
    let bits = size.trailing_zeros();
    for index in 0..size {
        let swapped = index.reverse_bits() >> (usize::BITS - bits);
        if swapped > index {
            real.swap(index, swapped);
            imaginary.swap(index, swapped);
        }
    }
}
