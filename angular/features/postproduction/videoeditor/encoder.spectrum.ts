import { EncoderSpectrum } from '@services/models/encoder.models';
import { LanguageKey } from '@shared/language/language.models';

export const SPECTRUM_MEDIA_ID = 'effect:spectrum';

export type EncoderSpectrumNumberField =
  'startX' | 'startY' | 'endX' | 'endY' | 'bars' | 'barHeight' | 'barOpacity';

export type EncoderSpectrumPointEnd = 'start' | 'end';

export interface EncoderSpectrumLimit {
  min: number;
  max: number;
  step: number;
}

export interface EncoderSpectrumControl {
  field: EncoderSpectrumNumberField;
  labelKey: LanguageKey;
  min: number;
  max: number;
  step: number;
  unit: string;
}

export const SPECTRUM_LIMITS: Record<EncoderSpectrumNumberField, EncoderSpectrumLimit> = {
  startX: { min: 0, max: 100, step: 0.1 },
  startY: { min: 0, max: 100, step: 0.1 },
  endX: { min: 0, max: 100, step: 0.1 },
  endY: { min: 0, max: 100, step: 0.1 },
  bars: { min: 4, max: 256, step: 1 },
  barHeight: { min: 0, max: 4000, step: 1 },
  barOpacity: { min: 0, max: 100, step: 1 },
};

export const SPECTRUM_BAR_CONTROLS: EncoderSpectrumControl[] = [
  control('bars', 'encoder.spectrum.bars', 4, 256, ''),
  control('barHeight', 'encoder.spectrum.barHeight', 0, 1080, 'px'),
  control('barOpacity', 'encoder.spectrum.barOpacity', 0, 100, '%'),
];

const HEX_COLOR = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
const PRECISION = 10;

function control(
  field: EncoderSpectrumNumberField,
  labelKey: LanguageKey,
  min: number,
  max: number,
  unit: string,
): EncoderSpectrumControl {
  return { field, labelKey, min, max, step: SPECTRUM_LIMITS[field].step, unit };
}

export function defaultSpectrum(trackId: string): EncoderSpectrum {
  return {
    trackId,
    startX: 10,
    startY: 80,
    endX: 90,
    endY: 80,
    bars: 64,
    barHeight: 240,
    barColor: '#ffffff',
    barOpacity: 100,
  };
}

function clampNumber(field: EncoderSpectrumNumberField, value: number, fallback: number): number {
  const limit = SPECTRUM_LIMITS[field];
  const safe = Number.isFinite(value) ? value : fallback;
  const bounded = Math.min(limit.max, Math.max(limit.min, safe));
  return limit.step >= 1 ? Math.round(bounded) : Math.round(bounded * PRECISION) / PRECISION;
}

export function normalizeColor(value: string, fallback: string): string {
  const found = HEX_COLOR.exec(value.trim());
  if (!found) {
    return fallback;
  }
  const digits = found[1].toLowerCase();
  const full = digits.length === 3 ? digits.replace(/./g, '$&$&') : digits;
  return `#${full}`;
}

export function clampSpectrum(next: EncoderSpectrum, previous: EncoderSpectrum): EncoderSpectrum {
  const fallback = { ...defaultSpectrum(previous.trackId), ...previous };
  const numbers = {} as Record<EncoderSpectrumNumberField, number>;
  for (const field of Object.keys(SPECTRUM_LIMITS) as EncoderSpectrumNumberField[]) {
    numbers[field] = clampNumber(field, next[field], fallback[field]);
  }
  return {
    trackId: next.trackId,
    ...numbers,
    barColor: normalizeColor(next.barColor ?? '', fallback.barColor),
  };
}

export function patchSpectrum(
  current: EncoderSpectrum,
  patch: Partial<EncoderSpectrum>,
): EncoderSpectrum {
  return clampSpectrum({ ...current, ...patch }, current);
}

export function resetSpectrum(current: EncoderSpectrum): EncoderSpectrum {
  return {
    ...defaultSpectrum(current.trackId),
    startX: current.startX,
    startY: current.startY,
    endX: current.endX,
    endY: current.endY,
  };
}
