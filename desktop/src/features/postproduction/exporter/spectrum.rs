use crate::features::postproduction::exporter::files::ExporterFiles;
use crate::features::postproduction::exporter::peaks::cache_key;
use crate::features::postproduction::exporter::peaks::decode_args;
use crate::shared::ffmpeg;
use std::path::Path;
use symphonia::core::dsp::complex::Complex;
use symphonia::core::dsp::fft::Fft;

pub type SpectrumFrame = [f32; SPECTRUM_BANDS];

pub const SPECTRUM_RATE: u32 = 30;
pub const SPECTRUM_BANDS: usize = 64;
const SAMPLE_RATE: u32 = 48_000;
const SAMPLE_FORMAT: &str = "f32le";
const SAMPLE_BYTES: usize = 4;
const FFT_SIZE: usize = 2048;
const BIN_COUNT: usize = FFT_SIZE / 2;
const STEPS_PER_FRAME: usize = 2;
const STEP_SAMPLES: usize = SAMPLE_RATE as usize / SPECTRUM_RATE as usize / STEPS_PER_FRAME;
const SMOOTHING: f32 = 0.55;
const BLACKMAN_ALPHA: f64 = 0.16;
const MIN_DECIBELS: f32 = -100.0;
const DECIBEL_RANGE: f32 = 70.0;
const LEVEL_MAX: f32 = 255.0;
const MIN_HZ: f64 = 60.0;
const MAX_HZ: f64 = 16_000.0;
const AVERAGE_SHARE: f32 = 0.4;
const PEAK_SHARE: f32 = 0.6;
const CONTRAST_FLOOR: f32 = 0.35;
const CONTRAST_GAMMA: f32 = 1.7;
const MILLIS: f64 = 1000.0;

enum Band {
    Pool { start: usize, end: usize },
    Blend { lower: usize, progress: f32 },
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SpectrumLevels(Vec<u8>);

impl SpectrumLevels {
    pub fn bytes(&self) -> &[u8] {
        &self.0
    }

    pub fn at(&self, media_ms: f64) -> SpectrumFrame {
        let frames = self.0.as_chunks::<SPECTRUM_BANDS>().0;
        let position = media_ms.max(0.0) / MILLIS * f64::from(SPECTRUM_RATE);
        let index = position.floor() as usize;
        let Some(lower) = frames.get(index) else {
            return silent_frame();
        };
        let upper = frames.get(index + 1).unwrap_or(lower);
        let progress = position.fract() as f32;
        std::array::from_fn(|band| {
            let (from, to) = (f32::from(lower[band]), f32::from(upper[band]));
            (from + (to - from) * progress) / LEVEL_MAX
        })
    }
}

struct Analyser {
    fft: Fft,
    window: Vec<f32>,
    samples: Vec<f32>,
    filled: usize,
    spectrum: Vec<Complex>,
    smoothed: Vec<f32>,
    bands: Vec<Band>,
    levels: Vec<u8>,
    steps: usize,
}

impl Analyser {
    fn new() -> Self {
        Self {
            fft: Fft::new(FFT_SIZE),
            window: (0..FFT_SIZE).map(blackman).collect(),
            samples: vec![0.0; FFT_SIZE + STEP_SAMPLES],
            filled: 0,
            spectrum: vec![Complex::default(); FFT_SIZE],
            smoothed: vec![0.0; BIN_COUNT],
            bands: (0..SPECTRUM_BANDS).map(band_of).collect(),
            levels: vec![0; SPECTRUM_BANDS],
            steps: 0,
        }
    }

    fn push(&mut self, sample: f32) {
        self.samples[FFT_SIZE + self.filled] = sample;
        self.filled += 1;
        if self.filled == STEP_SAMPLES {
            self.samples.copy_within(STEP_SAMPLES.., 0);
            self.filled = 0;
            self.step();
        }
    }

    fn step(&mut self) {
        for ((slot, sample), weight) in self
            .spectrum
            .iter_mut()
            .zip(&self.samples)
            .zip(&self.window)
        {
            *slot = Complex::new(sample * weight, 0.0);
        }
        self.fft.fft_inplace(&mut self.spectrum);
        for (smoothed, bin) in self.smoothed.iter_mut().zip(&self.spectrum) {
            let magnitude = bin.re.mul_add(bin.re, bin.im * bin.im).sqrt() / FFT_SIZE as f32;
            *smoothed = SMOOTHING * *smoothed + (1.0 - SMOOTHING) * magnitude;
        }
        self.steps += 1;
        if self.steps.is_multiple_of(STEPS_PER_FRAME) {
            let bytes: Vec<f32> = self.smoothed.iter().copied().map(decibel_byte).collect();
            self.levels
                .extend(self.bands.iter().map(|band| band_byte(band, &bytes)));
        }
    }
}

pub fn resolve(files: &ExporterFiles, file: &Path) -> Result<SpectrumLevels, String> {
    let key = cache_key(file);
    if let Some(cached) = files.read_spectrum(&key) {
        return Ok(SpectrumLevels(cached));
    }
    let levels = analyse(file)?;
    let _ = files.write_spectrum(&key, &levels.0);
    Ok(levels)
}

pub fn silent_frame() -> SpectrumFrame {
    [0.0; SPECTRUM_BANDS]
}

fn analyse(file: &Path) -> Result<SpectrumLevels, String> {
    let mut analyser = Analyser::new();
    let mut pending = Vec::new();
    ffmpeg::stream(
        &decode_args(file, SAMPLE_RATE, SAMPLE_FORMAT),
        &mut |bytes| {
            pending.extend_from_slice(bytes);
            let (samples, rest) = pending.as_chunks::<SAMPLE_BYTES>();
            for sample in samples {
                analyser.push(f32::from_le_bytes(*sample));
            }
            let used = pending.len() - rest.len();
            pending.drain(..used);
        },
    )?;
    Ok(SpectrumLevels(analyser.levels))
}

fn blackman(index: usize) -> f32 {
    let angle = std::f64::consts::TAU * index as f64 / FFT_SIZE as f64;
    let offset = 0.5 * (1.0 - BLACKMAN_ALPHA);
    let ripple = 0.5 * BLACKMAN_ALPHA * (2.0 * angle).cos();
    (offset - 0.5 * angle.cos() + ripple) as f32
}

fn band_of(index: usize) -> Band {
    let per_bin = f64::from(SAMPLE_RATE) / 2.0 / BIN_COUNT as f64;
    let ratio = MAX_HZ / MIN_HZ;
    let low = MIN_HZ * ratio.powf(index as f64 / SPECTRUM_BANDS as f64);
    let high = MIN_HZ * ratio.powf((index + 1) as f64 / SPECTRUM_BANDS as f64);
    let start = ((low / per_bin).floor() as usize).min(BIN_COUNT - 1);
    let end = ((high / per_bin).ceil() as usize)
        .max(start + 1)
        .min(BIN_COUNT);
    if end - start > 1 {
        return Band::Pool { start, end };
    }
    let centre = ((low * high).sqrt() / per_bin - 0.5).clamp(0.0, (BIN_COUNT - 1) as f64);
    Band::Blend {
        lower: centre.floor() as usize,
        progress: centre.fract() as f32,
    }
}

fn decibel_byte(magnitude: f32) -> f32 {
    let decibels = 20.0 * magnitude.log10();
    (LEVEL_MAX * (decibels - MIN_DECIBELS) / DECIBEL_RANGE)
        .floor()
        .clamp(0.0, LEVEL_MAX)
}

fn band_byte(band: &Band, bytes: &[f32]) -> u8 {
    let value = match *band {
        Band::Pool { start, end } => {
            let pool = &bytes[start..end];
            let average = pool.iter().sum::<f32>() / pool.len() as f32;
            let peak = pool.iter().copied().fold(0.0, f32::max);
            average * AVERAGE_SHARE + peak * PEAK_SHARE
        }
        Band::Blend { lower, progress } => {
            let upper = (lower + 1).min(bytes.len() - 1);
            bytes[lower] * (1.0 - progress) + bytes[upper] * progress
        }
    };
    (contrast(value / LEVEL_MAX) * LEVEL_MAX).round() as u8
}

fn contrast(value: f32) -> f32 {
    ((value - CONTRAST_FLOOR) / (1.0 - CONTRAST_FLOOR))
        .clamp(0.0, 1.0)
        .powf(CONTRAST_GAMMA)
}
