import { spectrumBands } from '@shared/utils/spectrum';

export const SPECTRUM_RATE = 44_100;

const FFT_SIZE = 2048;
const BINS = FFT_SIZE / 2;
const SMOOTHING = 0.55;
const STEPS = 4;
const STEP_MS = 1000 / 60;
const MIN_DB = -100;
const MAX_DB = -30;
const BYTE_MAX = 255;
const MIN_MAGNITUDE = 1e-12;
const PCM_SCALE = 32768;
const MS_PER_SECOND = 1000;

function blackman(size: number): Float32Array {
  const window = new Float32Array(size);
  for (let index = 0; index < size; index++) {
    const phase = (2 * Math.PI * index) / size;
    window[index] = 0.42 - 0.5 * Math.cos(phase) + 0.08 * Math.cos(2 * phase);
  }
  return window;
}

function stepWeights(): Float32Array {
  const weights = new Float32Array(STEPS);
  let total = 0;
  for (let step = 0; step < STEPS; step++) {
    weights[step] = (1 - SMOOTHING) * Math.pow(SMOOTHING, step);
    total += weights[step];
  }
  return weights.map(divideBy.bind(null, total));
}

function divideBy(divisor: number, value: number): number {
  return value / divisor;
}

function bitReversal(size: number): Uint32Array {
  const bits = Math.log2(size);
  const order = new Uint32Array(size);
  for (let index = 0; index < size; index++) {
    let reversed = 0;
    for (let bit = 0; bit < bits; bit++) reversed = (reversed << 1) | ((index >> bit) & 1);
    order[index] = reversed;
  }
  return order;
}

function twiddles(size: number): [Float32Array, Float32Array] {
  const cos = new Float32Array(size / 2);
  const sin = new Float32Array(size / 2);
  for (let index = 0; index < size / 2; index++) {
    const angle = (-2 * Math.PI * index) / size;
    cos[index] = Math.cos(angle);
    sin[index] = Math.sin(angle);
  }
  return [cos, sin];
}

function toByte(magnitude: number): number {
  const db = 20 * Math.log10(Math.max(magnitude, MIN_MAGNITUDE));
  const scaled = Math.floor((BYTE_MAX * (db - MIN_DB)) / (MAX_DB - MIN_DB));
  return Math.min(BYTE_MAX, Math.max(0, scaled));
}

export class EncoderSpectrumAnalyzer {
  private readonly window = blackman(FFT_SIZE);
  private readonly weights = stepWeights();
  private readonly order = bitReversal(FFT_SIZE);
  private readonly cos: Float32Array;
  private readonly sin: Float32Array;
  private readonly real = new Float32Array(FFT_SIZE);
  private readonly imaginary = new Float32Array(FFT_SIZE);
  private readonly smoothed = new Float32Array(BINS);
  private readonly bytes = new Uint8Array(BINS);

  constructor() {
    [this.cos, this.sin] = twiddles(FFT_SIZE);
  }

  levels(pcm: Int16Array | null, mediaMs: number, gain: number, bars: number): number[] {
    if (!pcm?.length || gain <= 0) {
      return new Array<number>(bars).fill(0);
    }
    this.smoothed.fill(0);
    for (let step = 0; step < STEPS; step++) {
      this.accumulate(pcm, mediaMs - step * STEP_MS, gain, this.weights[step]);
    }
    for (let bin = 0; bin < BINS; bin++) this.bytes[bin] = toByte(this.smoothed[bin]);
    return spectrumBands(this.bytes, bars, SPECTRUM_RATE);
  }

  private accumulate(pcm: Int16Array, ms: number, gain: number, weight: number): void {
    const end = Math.round((ms * SPECTRUM_RATE) / MS_PER_SECOND);
    const start = end - FFT_SIZE;
    const scale = gain / PCM_SCALE;
    for (let index = 0; index < FFT_SIZE; index++) {
      const sample = pcm[start + this.order[index]] ?? 0;
      this.real[index] = sample * scale * this.window[this.order[index]];
      this.imaginary[index] = 0;
    }
    this.transform();
    for (let bin = 0; bin < BINS; bin++) {
      const magnitude = Math.hypot(this.real[bin], this.imaginary[bin]) / FFT_SIZE;
      this.smoothed[bin] += weight * magnitude;
    }
  }

  private transform(): void {
    for (let span = 2; span <= FFT_SIZE; span *= 2) {
      const half = span / 2;
      const stride = FFT_SIZE / span;
      for (let start = 0; start < FFT_SIZE; start += span) {
        this.butterflies(start, half, stride);
      }
    }
  }

  private butterflies(start: number, half: number, stride: number): void {
    const real = this.real;
    const imaginary = this.imaginary;
    for (let offset = 0; offset < half; offset++) {
      const cos = this.cos[offset * stride];
      const sin = this.sin[offset * stride];
      const top = start + offset;
      const bottom = top + half;
      const productReal = real[bottom] * cos - imaginary[bottom] * sin;
      const productImaginary = real[bottom] * sin + imaginary[bottom] * cos;
      real[bottom] = real[top] - productReal;
      imaginary[bottom] = imaginary[top] - productImaginary;
      real[top] += productReal;
      imaginary[top] += productImaginary;
    }
  }
}
