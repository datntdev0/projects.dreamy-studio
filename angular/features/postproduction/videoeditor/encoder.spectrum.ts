import { EncoderSpectrum, EncoderSpectrumDisplay } from '@services/models/encoder.models';
import { EncoderSpectrumSide } from '@services/models/encoder.models';
import { LanguageKey } from '@shared/language/language.models';

export const SPECTRUM_MEDIA_ID = 'effect:spectrum';
export const SPECTRUM_PREVIEW_MAX_WIDTH = 960;

export type EncoderSpectrumNumberField =
  | 'startX'
  | 'startY'
  | 'endX'
  | 'endY'
  | 'startHz'
  | 'endHz'
  | 'bands'
  | 'maxHeight'
  | 'durationMs'
  | 'offsetMs'
  | 'thickness'
  | 'softness'
  | 'hueShift';

export type EncoderSpectrumFlagField =
  'polar' | 'blend' | 'dynamicHue' | 'symmetry' | 'averaging' | 'composite';

export type EncoderSpectrumColorField = 'insideColor' | 'outsideColor';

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

export interface EncoderSpectrumFlag {
  field: EncoderSpectrumFlagField;
  labelKey: LanguageKey;
}

export interface EncoderSpectrumChoice<T extends string> {
  value: T;
  labelKey: LanguageKey;
}

export const SPECTRUM_LIMITS: Record<EncoderSpectrumNumberField, EncoderSpectrumLimit> = {
  startX: { min: 0, max: 100, step: 0.1 },
  startY: { min: 0, max: 100, step: 0.1 },
  endX: { min: 0, max: 100, step: 0.1 },
  endY: { min: 0, max: 100, step: 0.1 },
  startHz: { min: 1, max: 22049, step: 1 },
  endHz: { min: 2, max: 22050, step: 1 },
  bands: { min: 1, max: 512, step: 1 },
  maxHeight: { min: 0, max: 4000, step: 1 },
  durationMs: { min: 1, max: 30000, step: 1 },
  offsetMs: { min: -60000, max: 60000, step: 1 },
  thickness: { min: 0, max: 200, step: 0.5 },
  softness: { min: 0, max: 100, step: 1 },
  hueShift: { min: 0, max: 1440, step: 1 },
};

export const SPECTRUM_SOURCE_CONTROLS: EncoderSpectrumControl[] = [
  control('durationMs', 'encoder.spectrum.durationMs', 1, 1000, 'ms'),
  control('offsetMs', 'encoder.spectrum.offsetMs', -1000, 1000, 'ms'),
];

export const SPECTRUM_FREQUENCY_CONTROLS: EncoderSpectrumControl[] = [
  control('startHz', 'encoder.spectrum.startHz', 1, 22050, 'Hz'),
  control('endHz', 'encoder.spectrum.endHz', 1, 22050, 'Hz'),
  control('bands', 'encoder.spectrum.bands', 1, 512, ''),
  control('maxHeight', 'encoder.spectrum.maxHeight', 0, 1080, 'px'),
];

export const SPECTRUM_DISPLAY_CONTROLS: EncoderSpectrumControl[] = [
  control('thickness', 'encoder.spectrum.thickness', 0, 50, 'px'),
  control('softness', 'encoder.spectrum.softness', 0, 100, '%'),
];

export const SPECTRUM_HUE_CONTROLS: EncoderSpectrumControl[] = [
  control('hueShift', 'encoder.spectrum.hueShift', 0, 360, '°'),
];

export const SPECTRUM_SOURCE_FLAGS: EncoderSpectrumFlag[] = [
  { field: 'averaging', labelKey: 'encoder.spectrum.averaging' },
];

export const SPECTRUM_PATH_FLAGS: EncoderSpectrumFlag[] = [
  { field: 'polar', labelKey: 'encoder.spectrum.polar' },
];

export const SPECTRUM_COLOR_FLAGS: EncoderSpectrumFlag[] = [
  { field: 'blend', labelKey: 'encoder.spectrum.blend' },
  { field: 'dynamicHue', labelKey: 'encoder.spectrum.dynamicHue' },
  { field: 'symmetry', labelKey: 'encoder.spectrum.symmetry' },
  { field: 'composite', labelKey: 'encoder.spectrum.composite' },
];

export const SPECTRUM_DISPLAYS: EncoderSpectrumChoice<EncoderSpectrumDisplay>[] = [
  { value: 'digital', labelKey: 'encoder.spectrum.display.digital' },
  { value: 'lines', labelKey: 'encoder.spectrum.display.lines' },
  { value: 'dots', labelKey: 'encoder.spectrum.display.dots' },
];

export const SPECTRUM_SIDES: EncoderSpectrumChoice<EncoderSpectrumSide>[] = [
  { value: 'a', labelKey: 'encoder.spectrum.side.a' },
  { value: 'b', labelKey: 'encoder.spectrum.side.b' },
  { value: 'both', labelKey: 'encoder.spectrum.side.both' },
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
    startY: 50,
    endX: 90,
    endY: 50,
    polar: false,
    startHz: 20,
    endHz: 4000,
    bands: 64,
    maxHeight: 240,
    durationMs: 90,
    offsetMs: 0,
    thickness: 8,
    softness: 50,
    insideColor: '#ffffff',
    outsideColor: '#7c3aed',
    blend: false,
    hueShift: 0,
    dynamicHue: false,
    symmetry: false,
    display: 'digital',
    side: 'both',
    averaging: true,
    composite: true,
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
  const numbers = {} as Record<EncoderSpectrumNumberField, number>;
  for (const field of Object.keys(SPECTRUM_LIMITS) as EncoderSpectrumNumberField[]) {
    numbers[field] = clampNumber(field, next[field], previous[field]);
  }
  const endHz = Math.max(numbers.endHz, numbers.startHz + 1);
  return {
    ...next,
    ...numbers,
    endHz,
    insideColor: normalizeColor(next.insideColor, previous.insideColor),
    outsideColor: normalizeColor(next.outsideColor, previous.outsideColor),
  };
}

export function patchSpectrum(
  current: EncoderSpectrum,
  patch: Partial<EncoderSpectrum>,
): EncoderSpectrum {
  return clampSpectrum({ ...current, ...patch }, current);
}

export function resetSpectrum(current: EncoderSpectrum): EncoderSpectrum {
  return defaultSpectrum(current.trackId);
}
