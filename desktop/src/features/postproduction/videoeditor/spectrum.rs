use crate::features::postproduction::videoeditor::models::EncoderSpectrum;
use crate::features::postproduction::videoeditor::models::spectrum_defaults;
use crate::features::postproduction::videoeditor::peaks::cache_key;
use crate::features::postproduction::videoeditor::peaks::decode_pcm;
use crate::features::postproduction::videoeditor::rules::require_media_id;
use crate::features::postproduction::videoeditor::service::EncoderWorkspace;
use crate::models::error::AppError;
use crate::models::error::AppErrorCode;
use crate::models::error::AppResult;
use std::f64::consts::PI;
use std::path::Path;
use std::sync::Arc;
use std::sync::Mutex;

pub const SPECTRUM_RATE: u32 = 44_100;

const PCM_CACHE_MAX: usize = 3;
const PCM_SCALE: f64 = 32768.0;
const FFT_SIZE: usize = 2048;
const BINS: usize = FFT_SIZE / 2;
const SMOOTHING: f64 = 0.55;
const STEPS: usize = 4;
const STEP_MS: f64 = 1000.0 / 60.0;
const MIN_DB: f64 = -100.0;
const MAX_DB: f64 = -30.0;
const MIN_MAGNITUDE: f64 = 1e-12;
const BYTE_MAX: f64 = 255.0;
const MIN_HZ: f64 = 60.0;
const MAX_HZ: f64 = 16_000.0;
const AVERAGE_WEIGHT: f64 = 0.4;
const PEAK_WEIGHT: f64 = 0.6;
const CONTRAST_FLOOR: f64 = 0.35;
const CONTRAST_GAMMA: f64 = 1.7;
const MS_PER_SECOND: f64 = 1000.0;

type PcmCache = Vec<(String, Arc<Vec<i16>>)>;

static PCM_CACHE: Mutex<PcmCache> = Mutex::new(Vec::new());

pub fn default_spectrum() -> EncoderSpectrum {
    EncoderSpectrum {
        track_id: String::new(),
        start_x: spectrum_defaults::start_x(),
        start_y: spectrum_defaults::start_y(),
        end_x: spectrum_defaults::end_x(),
        end_y: spectrum_defaults::end_y(),
        bars: spectrum_defaults::bars(),
        bar_height: spectrum_defaults::bar_height(),
        bar_color: spectrum_defaults::bar_color(),
        bar_opacity: spectrum_defaults::bar_opacity(),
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

pub fn spectrum_pcm(
    workspace: &EncoderWorkspace,
    project_id: i64,
    media_id: &str,
) -> AppResult<Vec<u8>> {
    require_media_id(media_id)?;
    let resolved = workspace.resolve_media(project_id, &[media_id.to_string()])?;
    let Some(path) = resolved
        .get(media_id)
        .filter(|item| !item.media.missing)
        .and_then(|item| item.file.as_deref())
    else {
        return Ok(Vec::new());
    };
    let pcm = cached_pcm(path).map_err(|error| AppError::new(AppErrorCode::Io, error))?;
    Ok(pcm.iter().flat_map(|sample| sample.to_le_bytes()).collect())
}

fn cache_lookup(key: &str) -> Option<Arc<Vec<i16>>> {
    let mut cache = PCM_CACHE
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let position = cache.iter().position(|(cached, _)| cached == key)?;
    let entry = cache.remove(position);
    let pcm = entry.1.clone();
    cache.push(entry);
    Some(pcm)
}

fn cache_store(key: String, pcm: Arc<Vec<i16>>) {
    let mut cache = PCM_CACHE
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    cache.retain(|(cached, _)| *cached != key);
    cache.push((key, pcm));
    let excess = cache.len().saturating_sub(PCM_CACHE_MAX);
    cache.drain(..excess);
}

enum BandRange {
    Span(usize, usize),
    Point(f64),
}

pub struct Analyzer {
    window: Vec<f64>,
    twiddles: Vec<(f64, f64)>,
    weights: [f64; STEPS],
    bands: Vec<BandRange>,
    real: Vec<f64>,
    imaginary: Vec<f64>,
    smoothed: Vec<f64>,
    bytes: Vec<u8>,
    levels: Vec<f32>,
}

impl Analyzer {
    pub fn new(bars: u32) -> Self {
        let count = bars.max(1) as usize;
        Self {
            window: blackman(FFT_SIZE),
            twiddles: twiddles(FFT_SIZE),
            weights: step_weights(),
            bands: band_ranges(count),
            real: vec![0.0; FFT_SIZE],
            imaginary: vec![0.0; FFT_SIZE],
            smoothed: vec![0.0; BINS],
            bytes: vec![0; BINS],
            levels: vec![0.0; count],
        }
    }

    pub fn silence(&mut self) -> &[f32] {
        self.levels.fill(0.0);
        &self.levels
    }

    pub fn levels(&mut self, pcm: &[i16], time_ms: f64, gain: f64) -> &[f32] {
        self.smoothed.fill(0.0);
        for step in 0..STEPS {
            self.accumulate(
                pcm,
                time_ms - step as f64 * STEP_MS,
                gain,
                self.weights[step],
            );
        }
        for (byte, magnitude) in self.bytes.iter_mut().zip(&self.smoothed) {
            *byte = to_byte(*magnitude);
        }
        for (level, band) in self.levels.iter_mut().zip(&self.bands) {
            *level = contrast(band_value(&self.bytes, band)) as f32;
        }
        &self.levels
    }

    fn accumulate(&mut self, pcm: &[i16], time_ms: f64, gain: f64, weight: f64) {
        let end = js_round(time_ms * f64::from(SPECTRUM_RATE) / MS_PER_SECOND) as i64;
        let start = end - FFT_SIZE as i64;
        for (index, window) in self.window.iter().enumerate() {
            self.real[index] = sample_at(pcm, start + index as i64) * gain * window;
        }
        self.imaginary.fill(0.0);
        fft(&mut self.real, &mut self.imaginary, &self.twiddles);
        let scale = weight / FFT_SIZE as f64;
        for (bin, total) in self.smoothed.iter_mut().enumerate() {
            *total += self.real[bin].hypot(self.imaginary[bin]) * scale;
        }
    }
}

fn js_round(value: f64) -> f64 {
    (value + 0.5).floor()
}

fn sample_at(pcm: &[i16], index: i64) -> f64 {
    usize::try_from(index)
        .ok()
        .and_then(|index| pcm.get(index))
        .map_or(0.0, |sample| f64::from(*sample) / PCM_SCALE)
}

fn blackman(size: usize) -> Vec<f64> {
    let length = size as f64;
    (0..size)
        .map(|index| {
            let phase = 2.0 * PI * index as f64 / length;
            0.42 - 0.5 * phase.cos() + 0.08 * (2.0 * phase).cos()
        })
        .collect()
}

fn step_weights() -> [f64; STEPS] {
    let mut weights = [0.0; STEPS];
    for (step, weight) in weights.iter_mut().enumerate() {
        *weight = (1.0 - SMOOTHING) * SMOOTHING.powi(step as i32);
    }
    let total: f64 = weights.iter().sum();
    weights.map(|weight| weight / total)
}

fn to_byte(magnitude: f64) -> u8 {
    let db = 20.0 * magnitude.max(MIN_MAGNITUDE).log10();
    (BYTE_MAX * (db - MIN_DB) / (MAX_DB - MIN_DB))
        .floor()
        .clamp(0.0, BYTE_MAX) as u8
}

fn band_ranges(count: usize) -> Vec<BandRange> {
    let rate = f64::from(SPECTRUM_RATE);
    let per_bin = rate / 2.0 / BINS as f64;
    let maximum = MAX_HZ.min(rate / 2.0);
    let ratio = maximum / MIN_HZ;
    (0..count)
        .map(|index| {
            let low = MIN_HZ * ratio.powf(index as f64 / count as f64);
            let high = MIN_HZ * ratio.powf((index + 1) as f64 / count as f64);
            band_range(low, high, per_bin)
        })
        .collect()
}

fn band_range(low: f64, high: f64, per_bin: f64) -> BandRange {
    let start = ((low / per_bin).floor() as usize).min(BINS - 1);
    let end = ((high / per_bin).ceil() as usize).max(start + 1).min(BINS);
    if end - start > 1 {
        return BandRange::Span(start, end);
    }
    let position = ((low * high).sqrt() / per_bin - 0.5).clamp(0.0, (BINS - 1) as f64);
    BandRange::Point(position)
}

fn band_value(bytes: &[u8], band: &BandRange) -> f64 {
    match *band {
        BandRange::Span(start, end) => {
            let slice = &bytes[start..end];
            let sum: f64 = slice.iter().map(|byte| f64::from(*byte)).sum();
            let peak = slice.iter().copied().max().unwrap_or(0);
            let average = sum / slice.len() as f64;
            (average * AVERAGE_WEIGHT + f64::from(peak) * PEAK_WEIGHT) / BYTE_MAX
        }
        BandRange::Point(position) => interpolate(bytes, position) / BYTE_MAX,
    }
}

fn interpolate(bytes: &[u8], position: f64) -> f64 {
    let lower = position.floor() as usize;
    let upper = (lower + 1).min(bytes.len() - 1);
    let fraction = position - lower as f64;
    let from = f64::from(bytes[lower]);
    from + (f64::from(bytes[upper]) - from) * fraction
}

fn contrast(raw: f64) -> f64 {
    ((raw - CONTRAST_FLOOR) / (1.0 - CONTRAST_FLOOR))
        .clamp(0.0, 1.0)
        .powf(CONTRAST_GAMMA)
}

fn twiddles(size: usize) -> Vec<(f64, f64)> {
    (0..size / 2)
        .map(|index| {
            let angle = -2.0 * PI * index as f64 / size as f64;
            (angle.cos(), angle.sin())
        })
        .collect()
}

fn fft(real: &mut [f64], imaginary: &mut [f64], twiddles: &[(f64, f64)]) {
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
    real: &mut [f64],
    imaginary: &mut [f64],
    twiddles: &[(f64, f64)],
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

fn reverse_bits(real: &mut [f64], imaginary: &mut [f64]) {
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
