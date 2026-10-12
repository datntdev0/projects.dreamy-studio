import { ExporterClip, ExporterMedia, ExporterSequence } from '@services/models/exporter.models';
import { ExporterSpectrum, ExporterSpectrumStyle } from '@services/models/exporter.models';
import { ExporterTimeline, ExporterTrack } from '@services/models/exporter.models';
import { LanguageKey } from '@shared/language/language.models';
import { clampUnit } from '@shared/utils/spectrum';

import { canAddTrack, insertMedia, newTrackId, patchClip } from './exporter.edit';
import { addTrack } from './exporter.edit';
import { ExporterMonitorSpectrum, ExporterOption, ExporterStageSize } from './exporter.models';
import { ExporterSpectrumCue, ExporterSpectrumRequest } from './exporter.models';
import { ExporterSpectrumPalette, ExporterSpectrumShape } from './exporter.models';
import { clipEnd, clipsAt, mediaById, trackCodes } from './exporter.rules';
import { SCALE_DEFAULT } from './exporter.transform';

interface SpectrumSpan {
  startMs: number;
  durationMs: number;
}

export const SPECTRUM_BANDS = 64;
export const SPECTRUM_SHAPES: ExporterSpectrumShape[] = [
  'bars',
  'mirror',
  'dots',
  'wave',
  'ring',
  'blob',
];
export const SPECTRUM_PALETTES: ExporterSpectrumPalette[] = [
  { id: 'snow', color: '#ffffff', accent: '#ffffff' },
  { id: 'ocean', color: '#38bdf8', accent: '#6366f1' },
  { id: 'sunset', color: '#fbbf24', accent: '#f43f5e' },
  { id: 'aurora', color: '#34d399', accent: '#22d3ee' },
  { id: 'neon', color: '#f472b6', accent: '#8b5cf6' },
  { id: 'gold', color: '#fde68a', accent: '#d97706' },
];

const MEDIA_PREFIX = 'fx:spectrum:';
const ROUND_SHAPES: ExporterSpectrumShape[] = ['ring', 'blob'];
const STRIP_SIZE: ExporterStageSize = { width: 1920, height: 360 };
const ROUND_SIZE: ExporterStageSize = { width: 1080, height: 1080 };
const ROUND_SCALE = 60;
const HALF_FRAME = 50;
const PERCENT = 100;
const SECOND = 1000;
const LEVEL_MAX = 255;
const DEMO_FALLOFF = 0.65;
const DEMO_BEAT = 0.35;

export function demoLevels(seconds: number): number[] {
  return Array.from({ length: SPECTRUM_BANDS }, demoLevel.bind(null, seconds));
}

export function hasSpectrumRoom(timeline: ExporterTimeline): boolean {
  return canAddTrack(timeline, 'video');
}

export function insertSpectrum(
  timeline: ExporterTimeline,
  request: ExporterSpectrumRequest,
  trackName: string,
): { timeline: ExporterTimeline; clipId: string | null } {
  const span = trackSpan(timeline, request.trackId);
  const mediaId = `${MEDIA_PREFIX}${request.shape}`;
  if (!span || !hasSpectrumRoom(timeline) || !mediaById(timeline, mediaId)) {
    return { timeline, clipId: null };
  }
  const trackId = newTrackId(timeline, 'video');
  const tracked = addTrack(timeline, 'video', trackName);
  const inserted = insertMedia(tracked, mediaId, trackId, span.startMs);
  if (!inserted.clipId) {
    return { timeline, clipId: null };
  }
  const { color, accent } = request.palette;
  const patch: Partial<ExporterClip> = {
    ...span,
    ...placementOf(request.shape, timeline.sequence),
    fit: 'contain',
    spectrum: { trackId: request.trackId, color, accent },
  };
  return { ...inserted, timeline: patchClip(inserted.timeline, inserted.clipId, patch) };
}

export function monitorSpectrum(
  timeline: ExporterTimeline,
  clip: ExporterClip,
  ms: number,
): ExporterMonitorSpectrum | null {
  const style = clip.spectrum;
  if (!style) {
    return null;
  }
  return {
    shape: shapeOf(clip.mediaId),
    color: style.color,
    accent: style.accent,
    cue: cueAt(timeline, style, ms),
  };
}

export function paletteKey(palette: ExporterSpectrumPalette): LanguageKey {
  return `exporter.spectrum.palette.${palette.id}` as LanguageKey;
}

export function shapeHintKey(shape: ExporterSpectrumShape): LanguageKey {
  return `exporter.spectrum.shape.${shape}.hint` as LanguageKey;
}

export function shapeKey(shape: ExporterSpectrumShape): LanguageKey {
  return `exporter.spectrum.shape.${shape}` as LanguageKey;
}

export function spectrumLevels(spectrum: ExporterSpectrum | null, mediaMs: number): number[] {
  const silent = new Array<number>(SPECTRUM_BANDS).fill(0);
  const frames = spectrum ? Math.floor(spectrum.levels.length / spectrum.bands) : 0;
  const position = spectrum ? (mediaMs / SECOND) * spectrum.rate : 0;
  const lower = Math.floor(position);
  if (!spectrum || lower < 0 || lower >= frames) {
    return silent;
  }
  const upper = Math.min(frames - 1, lower + 1);
  return silent.map(blendedLevel.bind(null, spectrum, lower, upper, position - lower));
}

export function spectrumMediaIds(timeline: ExporterTimeline): string[] {
  const tracks = new Set<string>();
  for (const clip of timeline.clips) {
    if (clip.spectrum) {
      tracks.add(clip.spectrum.trackId);
    }
  }
  const ids = new Set<string>();
  for (const clip of timeline.clips) {
    if (tracks.has(clip.trackId) && isPlayableAudio(mediaById(timeline, clip.mediaId))) {
      ids.add(clip.mediaId);
    }
  }
  return [...ids];
}

export function spectrumSize(shape: ExporterSpectrumShape): ExporterStageSize {
  return ROUND_SHAPES.includes(shape) ? ROUND_SIZE : STRIP_SIZE;
}

export function spectrumSources(timeline: ExporterTimeline): ExporterOption<string>[] {
  const codes = trackCodes(timeline.tracks);
  const sources: ExporterOption<string>[] = [];
  for (let index = 0; index < timeline.tracks.length; index++) {
    const track = timeline.tracks[index];
    if (isSource(timeline, track)) {
      sources.push({ value: track.id, label: `${codes[index]} · ${track.name}` });
    }
  }
  return sources;
}

function blendedLevel(
  spectrum: ExporterSpectrum,
  lower: number,
  upper: number,
  weight: number,
  _: number,
  band: number,
): number {
  const from = spectrum.levels[lower * spectrum.bands + band] ?? 0;
  const to = spectrum.levels[upper * spectrum.bands + band] ?? 0;
  return (from + (to - from) * weight) / LEVEL_MAX;
}

function cueAt(
  timeline: ExporterTimeline,
  style: ExporterSpectrumStyle,
  ms: number,
): ExporterSpectrumCue | null {
  for (const clip of clipsAt(timeline, ms)) {
    if (clip.trackId === style.trackId && isPlayableAudio(mediaById(timeline, clip.mediaId))) {
      return { mediaId: clip.mediaId, mediaMs: clip.inMs + ms - clip.startMs };
    }
  }
  return null;
}

function demoLevel(seconds: number, _: unknown, band: number): number {
  const position = band / SPECTRUM_BANDS;
  const beat = 1 - DEMO_BEAT + DEMO_BEAT * Math.sin(seconds * 5);
  const swell = 0.5 + 0.5 * Math.sin(band * 0.55 + seconds * 3.1);
  const ripple = 0.5 + 0.5 * Math.sin(band * 1.7 - seconds * 4.3);
  return clampUnit((1 - DEMO_FALLOFF * position) * beat * (0.25 + 0.5 * swell + 0.25 * ripple));
}

function isPlayableAudio(media: ExporterMedia | null): boolean {
  return media?.kind === 'audio' && !media.missing;
}

function isSource(timeline: ExporterTimeline, track: ExporterTrack): boolean {
  return track.kind === 'audio' && trackSpan(timeline, track.id) !== null;
}

function placementOf(
  shape: ExporterSpectrumShape,
  sequence: ExporterSequence,
): Pick<ExporterClip, 'scale' | 'x' | 'y'> {
  if (ROUND_SHAPES.includes(shape)) {
    return { scale: ROUND_SCALE, x: 0, y: 0 };
  }
  const height = (sequence.width / STRIP_SIZE.width) * STRIP_SIZE.height;
  const share = Math.min(PERCENT, (height / sequence.height) * PERCENT);
  return { scale: SCALE_DEFAULT, x: 0, y: Math.round((HALF_FRAME - share / 2) * 100) / 100 };
}

function shapeOf(mediaId: string): ExporterSpectrumShape {
  const shape = mediaId.slice(MEDIA_PREFIX.length) as ExporterSpectrumShape;
  return SPECTRUM_SHAPES.includes(shape) ? shape : SPECTRUM_SHAPES[0];
}

function trackSpan(timeline: ExporterTimeline, trackId: string): SpectrumSpan | null {
  let start = Number.POSITIVE_INFINITY;
  let end = 0;
  for (const clip of timeline.clips) {
    if (clip.trackId === trackId && isPlayableAudio(mediaById(timeline, clip.mediaId))) {
      start = Math.min(start, clip.startMs);
      end = Math.max(end, clipEnd(clip));
    }
  }
  return end > start ? { startMs: start, durationMs: end - start } : null;
}
