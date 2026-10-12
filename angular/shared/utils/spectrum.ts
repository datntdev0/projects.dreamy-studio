const BYTE_MAX = 255;
const SPECTRUM_FLOOR = 0.35;
const SPECTRUM_GAMMA = 1.7;
const SPECTRUM_MIN_HZ = 60;
const SPECTRUM_MAX_HZ = 16_000;
const AVERAGE_SHARE = 0.4;
const PEAK_SHARE = 0.6;

export function clampUnit(value: number, minimum = 0, maximum = 1): number {
  return Math.max(minimum, Math.min(maximum, value));
}

export function decodeBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const values = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) values[index] = binary.charCodeAt(index);
  return values;
}

export function interpolateBytes(values: Uint8Array, position: number): number {
  const lower = Math.floor(position);
  const upper = Math.min(values.length - 1, lower + 1);
  const progress = position - lower;
  return ((values[lower] ?? 0) * (1 - progress) + (values[upper] ?? 0) * progress) / BYTE_MAX;
}

function averageBytes(values: Uint8Array, start: number, end: number): number {
  let total = 0;
  for (let index = start; index < end; index++) total += values[index] as number;
  return end > start ? total / (end - start) / BYTE_MAX : 0;
}

function peakBytes(values: Uint8Array, start: number, end: number): number {
  let maximum = 0;
  for (let index = start; index < end; index++)
    if ((values[index] ?? 0) > maximum) maximum = values[index] as number;
  return maximum / BYTE_MAX;
}

export function spectrumContrast(value: number): number {
  return Math.pow(clampUnit((value - SPECTRUM_FLOOR) / (1 - SPECTRUM_FLOOR)), SPECTRUM_GAMMA);
}

function bandLevel(freq: Uint8Array, perBin: number, low: number, high: number): number {
  const start = Math.min(freq.length - 1, Math.floor(low / perBin));
  const end = Math.min(freq.length, Math.max(start + 1, Math.ceil(high / perBin)));
  if (end - start > 1) {
    return (
      averageBytes(freq, start, end) * AVERAGE_SHARE + peakBytes(freq, start, end) * PEAK_SHARE
    );
  }
  const center = clampUnit(Math.sqrt(low * high) / perBin - 0.5, 0, freq.length - 1);
  return interpolateBytes(freq, center);
}

export function spectrumBands(freq: Uint8Array, count: number, sampleRate: number): number[] {
  const values: number[] = [];
  const perBin = sampleRate / 2 / freq.length;
  const maximum = Math.min(SPECTRUM_MAX_HZ, sampleRate / 2);
  const ratio = maximum / SPECTRUM_MIN_HZ;
  for (let index = 0; index < count; index++) {
    const low = SPECTRUM_MIN_HZ * Math.pow(ratio, index / count);
    const high = SPECTRUM_MIN_HZ * Math.pow(ratio, (index + 1) / count);
    values.push(spectrumContrast(bandLevel(freq, perBin, low, high)));
  }
  return values;
}
