import { EncoderClip, EncoderMedia, EncoderMediaKind } from '@services/models/encoder.models';
import { EncoderFit, EncoderMediaSource, EncoderMotion } from '@services/models/encoder.models';
import { EncoderTimeline, EncoderUnit } from '@services/models/encoder.models';
import { EncoderTrack, EncoderTrackKind, EncoderTransition } from '@services/models/encoder.models';
import { LanguageKey } from '@shared/language/language.models';

import { EncoderBinFilter, EncoderBinGroup, EncoderBinSection } from './encoder.models';
import { EncoderClipBox, EncoderMonitorBox, EncoderMonitorFrame } from './encoder.models';
import { EncoderMonitorLayer, EncoderMonitorSpectrum } from './encoder.models';
import { EncoderMonitorVideo, EncoderSpectrumHandles } from './encoder.models';
import { EncoderNarrationGroup } from './encoder.models';
import { EncoderRulerTick, EncoderSpan, EncoderTrackRow } from './encoder.models';
import { EncoderView, EncoderViewport } from './encoder.models';
import { boundRect, pictureRect } from './encoder.transform';

export const ZOOM_MIN = 4;
export const ZOOM_MAX = 160;
export const ZOOM_STEP = 1.5;
export const ZOOM_DEFAULT = 24;
export const TAIL_SECONDS = 20;
export const SNAP_PX = 8;
export const MIN_CLIP_MS = 200;
export const STILL_MS = 4000;
export const BIN_WIDTH_LIMITS = { min: 220, max: 560, initial: 300 };
export const TIMELINE_HEIGHT_LIMITS = { min: 160, max: 960, initial: 320 };
export const TITLE_MS = 3000;
export const TRACKS_PER_KIND_MAX = 32;
export const TRACK_NAME_MAX = 40;
export const WAVEFORM_LEVEL_MAX = 255;

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const TICK_MIN_PX = 72;
const TICK_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
const TICK_DIVISIONS = 4;
const WAVE_HEIGHT = 100;
const FULL_VOLUME = 100;
const WAVE_BLEED_PX = 64;
const MOTION_GAIN = 0.12;
const PAN_GAIN = 6;

export const BIN_SOURCES: EncoderMediaSource[] = [
  'storyboard',
  'canvas',
  'audiobook',
  'library',
  'import',
];

export const BIN_FILTERS: EncoderBinFilter[] = ['all', 'image', 'video', 'audio'];

export const MOTIONS: EncoderMotion[] = ['none', 'zoom-in', 'zoom-out', 'pan-left', 'pan-right'];

export const FITS: EncoderFit[] = ['cover', 'contain'];

export const TRANSITIONS: EncoderTransition[] = ['cut', 'fade', 'dissolve', 'wipe'];

export const MEDIA_ICONS: Record<EncoderMediaKind, string> = {
  video: 'film',
  image: 'image',
  audio: 'music',
  title: 'page',
  spectrum: 'spectrum',
};

export const SOURCE_ICONS: Record<EncoderMediaSource, string> = {
  storyboard: 'frames',
  canvas: 'nodes',
  audiobook: 'mic',
  library: 'library',
  import: 'upload',
  title: 'page',
  effect: 'spectrum',
};

export function defaultView(): EncoderView {
  return {
    selectedClipId: null,
    playheadMs: 0,
    pxPerSec: ZOOM_DEFAULT,
    playing: false,
    snapping: true,
    tool: 'select',
    binFilter: 'all',
    binQuery: '',
    binCollapsed: [],
    markInMs: null,
    markOutMs: null,
  };
}

function pad(value: number, length = 2): string {
  return String(Math.floor(value)).padStart(length, '0');
}

export function timecode(ms: number, fps: number): string {
  const safe = Math.max(0, ms);
  const frames = Math.floor(((safe % SECOND) / SECOND) * fps);
  return `${pad(safe / HOUR)}:${pad((safe % HOUR) / MINUTE)}:${pad((safe % MINUTE) / SECOND)}:${pad(frames)}`;
}

export function shortTime(ms: number): string {
  const safe = Math.max(0, Math.round(ms / SECOND));
  return `${Math.floor(safe / 60)}:${pad(safe % 60)}`;
}

export function secondsText(ms: number): string {
  return `${(ms / SECOND).toFixed(1)}s`;
}

export function msToPx(ms: number, pxPerSec: number): number {
  return (ms / SECOND) * pxPerSec;
}

export function pxToMs(px: number, pxPerSec: number): number {
  return (px / pxPerSec) * SECOND;
}

export function frameMs(fps: number): number {
  return SECOND / fps;
}

export function clampZoom(pxPerSec: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, pxPerSec));
}

export function clipEnd(clip: EncoderClip): number {
  return clip.startMs + clip.durationMs;
}

export function timelineDuration(timeline: EncoderTimeline): number {
  let end = 0;
  for (const clip of timeline.clips) {
    end = Math.max(end, clipEnd(clip));
  }
  return end;
}

export function canvasWidth(durationMs: number, pxPerSec: number): number {
  return msToPx(durationMs + TAIL_SECONDS * SECOND, pxPerSec);
}

export function mediaById(timeline: EncoderTimeline, id: string): EncoderMedia | null {
  for (const media of timeline.media) {
    if (media.id === id) {
      return media;
    }
  }
  return null;
}

export function clipById(timeline: EncoderTimeline, id: string | null): EncoderClip | null {
  for (const clip of timeline.clips) {
    if (clip.id === id) {
      return clip;
    }
  }
  return null;
}

export function trackById(timeline: EncoderTimeline, id: string): EncoderTrack | null {
  for (const track of timeline.tracks) {
    if (track.id === id) {
      return track;
    }
  }
  return null;
}

export function trackKindOf(kind: EncoderMediaKind): EncoderTrackKind {
  return kind === 'audio' ? 'audio' : 'video';
}

export function isTimed(kind: EncoderMediaKind): boolean {
  return kind === 'video' || kind === 'audio';
}

function tickStep(pxPerSec: number): number {
  for (const step of TICK_STEPS) {
    if (step * pxPerSec >= TICK_MIN_PX) {
      return step;
    }
  }
  return TICK_STEPS[TICK_STEPS.length - 1];
}

export function rulerTicks(widthPx: number, pxPerSec: number): EncoderRulerTick[] {
  const step = tickStep(pxPerSec);
  const minor = (step * pxPerSec) / TICK_DIVISIONS;
  const ticks: EncoderRulerTick[] = [];
  for (let index = 0; index * minor <= widthPx; index++) {
    const major = index % TICK_DIVISIONS === 0;
    const label = major ? shortTime((index / TICK_DIVISIONS) * step * SECOND) : null;
    ticks.push({ left: index * minor, label });
  }
  return ticks;
}

export function trackCodes(tracks: EncoderTrack[]): string[] {
  const videoCount = tracks.filter(isVideoTrack).length;
  let video = videoCount;
  let audio = 0;
  const codes: string[] = [];
  for (const track of tracks) {
    codes.push(track.kind === 'video' ? `V${video--}` : `A${++audio}`);
  }
  return codes;
}

function isVideoTrack(track: EncoderTrack): boolean {
  return track.kind === 'video';
}

export function neighborTrackIndex(
  tracks: EncoderTrack[],
  trackId: string,
  direction: -1 | 1,
): number {
  const index = tracks.findIndex(hasTrackId.bind(null, trackId));
  const neighbor = tracks[index + direction];
  return index >= 0 && neighbor?.kind === tracks[index].kind ? index + direction : -1;
}

function hasTrackId(trackId: string, track: EncoderTrack): boolean {
  return track.id === trackId;
}

export function waveformPath(peaks: number[], fromRatio: number, toRatio: number): string {
  const first = Math.floor(fromRatio * peaks.length);
  const last = Math.max(first + 1, Math.ceil(toRatio * peaks.length));
  const slice = peaks.slice(first, last);
  const mid = WAVE_HEIGHT / 2;
  let top = '';
  let bottom = '';
  for (let index = 0; index < slice.length; index++) {
    const amp = slice[index] * mid;
    top += `L${index} ${mid - amp}`;
    bottom = `L${index} ${mid + amp}` + bottom;
  }
  return `M0 ${mid}${top}${bottom}Z`;
}

export function waveViewBox(peaks: number[], fromRatio: number, toRatio: number): string {
  const count = Math.max(
    1,
    Math.ceil(toRatio * peaks.length) - Math.floor(fromRatio * peaks.length),
  );
  return `0 0 ${count - 1} ${WAVE_HEIGHT}`;
}

export function waveGain(volume: number): number {
  return Math.max(0, volume) / FULL_VOLUME;
}

export function visibleSpan(left: number, width: number, viewport: EncoderViewport): EncoderSpan {
  const start = Math.max(left, viewport.left - WAVE_BLEED_PX);
  const end = Math.min(left + width, viewport.right + WAVE_BLEED_PX);
  const offset = Math.floor(start - left);
  return { offset, width: Math.max(0, Math.ceil(end - left) - offset) };
}

function bucketLevel(peaks: number[], first: number, last: number): number {
  const end = Math.min(last, peaks.length);
  let top = 0;
  for (let index = Math.max(0, first); index < end; index++) {
    top = Math.max(top, peaks[index]);
  }
  return top / WAVEFORM_LEVEL_MAX;
}

export function waveColumns(
  peaks: number[],
  rate: number,
  fromMs: number,
  toMs: number,
  columns: number,
): number[] {
  const levels = new Array<number>(Math.max(0, columns)).fill(0);
  if (levels.length === 0 || peaks.length === 0 || toMs <= fromMs) {
    return levels;
  }
  const origin = (fromMs / SECOND) * rate;
  const perColumn = (((toMs - fromMs) / SECOND) * rate) / levels.length;
  for (let column = 0; column < levels.length; column++) {
    const first = Math.floor(origin + column * perColumn);
    const last = Math.max(first + 1, Math.ceil(origin + (column + 1) * perColumn));
    levels[column] = bucketLevel(peaks, first, last);
  }
  return levels;
}

function waveRange(clip: EncoderClip, media: EncoderMedia): [number, number] {
  return [clip.inMs / media.durationMs, (clip.inMs + clip.durationMs) / media.durationMs];
}

function waveOf(clip: EncoderClip, media: EncoderMedia): string | null {
  if (!media.peaks || media.peaks.length === 0) {
    return null;
  }
  const [from, to] = waveRange(clip, media);
  return waveformPath(media.peaks, from, to);
}

function waveBoxOf(clip: EncoderClip, media: EncoderMedia): string {
  const [from, to] = waveRange(clip, media);
  return media.peaks ? waveViewBox(media.peaks, from, to) : '0 0 1 100';
}

function trackCodeOf(timeline: EncoderTimeline, codes: string[], trackId: string): string {
  return codes[timeline.tracks.findIndex(hasTrackId.bind(null, trackId))] ?? '—';
}

function boxLabel(
  timeline: EncoderTimeline,
  codes: string[],
  clip: EncoderClip,
  media: EncoderMedia,
): string {
  if (media.kind === 'spectrum' && clip.spectrum) {
    return `${media.name} · ${trackCodeOf(timeline, codes, clip.spectrum.trackId)}`;
  }
  return media.kind === 'title' && clip.text ? clip.text : media.name;
}

function boxOf(
  timeline: EncoderTimeline,
  view: EncoderView,
  codes: string[],
  clip: EncoderClip,
): EncoderClipBox | null {
  const media = mediaById(timeline, clip.mediaId);
  if (!media) {
    return null;
  }
  const fade = clip.transition === 'cut' ? 0 : clip.transitionMs;
  return {
    clip,
    media,
    left: msToPx(clip.startMs, view.pxPerSec),
    width: Math.max(2, msToPx(clip.durationMs, view.pxPerSec)),
    selected: clip.id === view.selectedClipId,
    thumb: media.thumb,
    wave: waveOf(clip, media),
    waveBox: waveBoxOf(clip, media),
    fadeWidth: msToPx(fade, view.pxPerSec),
    label: boxLabel(timeline, codes, clip, media),
  };
}

export function trackRows(timeline: EncoderTimeline, view: EncoderView): EncoderTrackRow[] {
  const codes = trackCodes(timeline.tracks);
  const rows: EncoderTrackRow[] = [];
  timeline.tracks.forEach(pushRow.bind(null, rows, codes, timeline, view));
  return rows;
}

function pushRow(
  rows: EncoderTrackRow[],
  codes: string[],
  timeline: EncoderTimeline,
  view: EncoderView,
  track: EncoderTrack,
  index: number,
): void {
  const boxes: EncoderClipBox[] = [];
  for (const clip of timeline.clips) {
    const box = clip.trackId === track.id ? boxOf(timeline, view, codes, clip) : null;
    if (box) {
      boxes.push(box);
    }
  }
  rows.push({
    track,
    code: codes[index],
    boxes,
    canMoveUp: neighborTrackIndex(timeline.tracks, track.id, -1) >= 0,
    canMoveDown: neighborTrackIndex(timeline.tracks, track.id, 1) >= 0,
  });
}

function covers(clip: EncoderClip, ms: number): boolean {
  return clip.startMs <= ms && ms < clipEnd(clip);
}

export function clipsAt(timeline: EncoderTimeline, ms: number): EncoderClip[] {
  return timeline.clips.filter(isCovering.bind(null, ms));
}

function isCovering(ms: number, clip: EncoderClip): boolean {
  return covers(clip, ms);
}

function motionTransform(clip: EncoderClip, progress: number): string {
  const gain = progress * MOTION_GAIN;
  const pan = progress * PAN_GAIN;
  const moves: Record<EncoderMotion, string> = {
    none: 'none',
    'zoom-in': `scale(${1 + gain})`,
    'zoom-out': `scale(${1 + MOTION_GAIN - gain})`,
    'pan-left': `scale(${1 + MOTION_GAIN}) translateX(${PAN_GAIN / 2 - pan}%)`,
    'pan-right': `scale(${1 + MOTION_GAIN}) translateX(${pan - PAN_GAIN / 2}%)`,
  };
  return moves[clip.motion];
}

function fadeOf(clip: EncoderClip, ms: number): number {
  if (clip.transition === 'cut' || clip.transitionMs <= 0) {
    return 1;
  }
  return Math.min(1, (ms - clip.startMs) / clip.transitionMs);
}

function isVisualMedia(media: EncoderMedia | null): media is EncoderMedia {
  return media !== null && (media.kind === 'image' || media.kind === 'video');
}

function isVisibleVideo(track: EncoderTrack): boolean {
  return track.kind === 'video' && !track.hidden;
}

function visibleVideoTracks(timeline: EncoderTimeline): EncoderTrack[] {
  return [...timeline.tracks].reverse().filter(isVisibleVideo);
}

function stackOrder(position: number): number {
  return (position + 1) * 2;
}

function titleOn(timeline: EncoderTimeline, ms: number, track: EncoderTrack): EncoderClip | null {
  for (const clip of timeline.clips) {
    const media =
      clip.trackId === track.id && covers(clip, ms) ? mediaById(timeline, clip.mediaId) : null;
    if (media?.kind === 'title') {
      return clip;
    }
  }
  return null;
}

function titleAt(
  timeline: EncoderTimeline,
  ms: number,
): { clip: EncoderClip; order: number } | null {
  const tracks = visibleVideoTracks(timeline);
  for (let position = tracks.length - 1; position >= 0; position--) {
    const clip = titleOn(timeline, ms, tracks[position]);
    if (clip) {
      return { clip, order: stackOrder(position) + 1 };
    }
  }
  return null;
}

function pictureSource(media: EncoderMedia): string | null {
  return media.kind === 'image' ? (media.url ?? media.thumb) : media.thumb;
}

function videoOf(media: EncoderMedia, clip: EncoderClip, ms: number): EncoderMonitorVideo | null {
  if (media.kind !== 'video' || !media.url) {
    return null;
  }
  return {
    url: media.url,
    mediaMs: clip.inMs + ms - clip.startMs,
    volume: Math.min(1, clip.volume / FULL_VOLUME),
  };
}

export function frameRatio(timeline: EncoderTimeline): number {
  return timeline.sequence.width / timeline.sequence.height;
}

function layerOf(
  timeline: EncoderTimeline,
  ms: number,
  clip: EncoderClip,
  media: EncoderMedia,
  order: number,
): EncoderMonitorLayer {
  const progress = (ms - clip.startMs) / clip.durationMs;
  return {
    clipId: clip.id,
    order,
    name: media.name,
    kind: media.kind,
    fit: clip.fit,
    source: pictureSource(media),
    video: videoOf(media, clip, ms),
    bound: boundRect(clip),
    picture: pictureRect(clip, media, frameRatio(timeline)),
    motion: motionTransform(clip, progress),
    opacity: (fadeOf(clip, ms) * clip.opacity) / FULL_VOLUME,
  };
}

function layersAt(timeline: EncoderTimeline, ms: number): EncoderMonitorLayer[] {
  const layers: EncoderMonitorLayer[] = [];
  const tracks = visibleVideoTracks(timeline);
  for (let position = 0; position < tracks.length; position++) {
    for (const clip of timeline.clips) {
      const media =
        clip.trackId === tracks[position].id && covers(clip, ms) ? mediaOf(timeline, clip) : null;
      if (isVisualMedia(media) && !media.missing) {
        layers.push(layerOf(timeline, ms, clip, media, stackOrder(position)));
      }
    }
  }
  return layers;
}

function mediaOf(timeline: EncoderTimeline, clip: EncoderClip): EncoderMedia | null {
  return mediaById(timeline, clip.mediaId);
}

function isSpectrumClip(timeline: EncoderTimeline, clip: EncoderClip): boolean {
  const media = mediaOf(timeline, clip);
  return media?.kind === 'spectrum' && !media.missing && !!clip.spectrum;
}

function audioSourceAt(
  timeline: EncoderTimeline,
  trackId: string,
  ms: number,
): EncoderMonitorSpectrum['source'] {
  const track = trackById(timeline, trackId);
  for (const clip of track?.kind === 'audio' ? timeline.clips : []) {
    const media = clip.trackId === trackId && covers(clip, ms) ? mediaOf(timeline, clip) : null;
    if (media?.kind === 'audio' && !media.missing) {
      return {
        mediaId: media.id,
        mediaMs: Math.round(clip.inMs + ms - clip.startMs),
        gain: waveGain(clip.volume),
      };
    }
  }
  return { mediaId: null, mediaMs: 0, gain: 0 };
}

function spectrumOf(
  timeline: EncoderTimeline,
  ms: number,
  clip: EncoderClip,
  order: number,
): EncoderMonitorSpectrum | null {
  const spectrum = clip.spectrum;
  if (!spectrum) {
    return null;
  }
  return {
    clipId: clip.id,
    order,
    opacity: (fadeOf(clip, ms) * clip.opacity) / FULL_VOLUME,
    source: audioSourceAt(timeline, spectrum.trackId, ms + spectrum.offsetMs),
    spectrum,
  };
}

function spectraAt(timeline: EncoderTimeline, ms: number): EncoderMonitorSpectrum[] {
  const spectra: EncoderMonitorSpectrum[] = [];
  const tracks = visibleVideoTracks(timeline);
  for (let position = 0; position < tracks.length; position++) {
    for (const clip of timeline.clips) {
      const found =
        clip.trackId === tracks[position].id && covers(clip, ms) && isSpectrumClip(timeline, clip)
          ? spectrumOf(timeline, ms, clip, stackOrder(position))
          : null;
      if (found) {
        spectra.push(found);
      }
    }
  }
  return spectra;
}

export function spectrumHandles(
  timeline: EncoderTimeline,
  clip: EncoderClip | null,
  ms: number,
): EncoderSpectrumHandles | null {
  const spectrum = clip?.spectrum;
  if (!clip || !spectrum || !covers(clip, ms) || !isSpectrumClip(timeline, clip)) {
    return null;
  }
  return {
    clipId: clip.id,
    start: { x: spectrum.startX, y: spectrum.startY },
    end: { x: spectrum.endX, y: spectrum.endY },
    polar: spectrum.polar,
    locked: trackById(timeline, clip.trackId)?.locked ?? true,
  };
}

export function monitorFrame(timeline: EncoderTimeline, ms: number): EncoderMonitorFrame {
  const layers = layersAt(timeline, ms);
  const title = titleAt(timeline, ms);
  return {
    layers,
    spectra: spectraAt(timeline, ms),
    name: layers.length > 0 ? layers[layers.length - 1].name : '',
    title: title ? title.clip.text : null,
    titleOpacity: title ? fadeOf(title.clip, ms) : 0,
    titleOrder: title?.order ?? 0,
  };
}

export function monitorBox(
  timeline: EncoderTimeline,
  clip: EncoderClip | null,
  ms: number,
): EncoderMonitorBox | null {
  const media = clip ? mediaOf(timeline, clip) : null;
  if (!clip || !isVisualMedia(media) || media.missing || !covers(clip, ms)) {
    return null;
  }
  return {
    clipId: clip.id,
    picture: pictureRect(clip, media, frameRatio(timeline)),
    locked: trackById(timeline, clip.trackId)?.locked ?? true,
  };
}

function matchesBin(filter: EncoderBinFilter, needle: string, media: EncoderMedia): boolean {
  if (!isBinMedia(media)) {
    return false;
  }
  const kindOk = filter === 'all' || media.kind === filter;
  return kindOk && (!needle || media.name.toLocaleLowerCase().includes(needle));
}

export function binGroups(timeline: EncoderTimeline, view: EncoderView): EncoderBinGroup[] {
  const needle = view.binQuery.trim().toLocaleLowerCase();
  const items = timeline.media.filter(matchesBin.bind(null, view.binFilter, needle));
  const groups: EncoderBinGroup[] = [];
  for (const source of BIN_SOURCES) {
    const inSource = items.filter(isFromSource.bind(null, source));
    if (inSource.length > 0) {
      const sections = sectionsOf(source, inSource);
      const collapsed = view.binCollapsed.includes(source);
      groups.push({ source, labelKey: sourceKey(source), items: inSource, sections, collapsed });
    }
  }
  return groups;
}

export function isBinMedia(media: EncoderMedia): boolean {
  return media.kind !== 'title' && media.kind !== 'spectrum' && BIN_SOURCES.includes(media.source);
}

function sectionsOf(source: EncoderMediaSource, items: EncoderMedia[]): EncoderBinSection[] {
  if (source !== 'audiobook') {
    return [{ label: null, items }];
  }
  return groupByLabel(items).map(sectionFrom);
}

function sectionFrom(group: EncoderNarrationGroup): EncoderBinSection {
  return { label: group.label, items: group.items };
}

export function groupByLabel(items: EncoderMedia[]): EncoderNarrationGroup[] {
  const groups = new Map<string, EncoderMedia[]>();
  for (const media of items) {
    groups.set(media.group, [...(groups.get(media.group) ?? []), media]);
  }
  return [...groups].map(narrationGroupOf);
}

function narrationGroupOf([label, items]: [string, EncoderMedia[]]): EncoderNarrationGroup {
  return { label, items };
}

function isFromSource(source: EncoderMediaSource, media: EncoderMedia): boolean {
  return media.source === source;
}

export function sourceKey(source: EncoderMediaSource): LanguageKey {
  return `encoder.source.${source}` as LanguageKey;
}

export function kindKey(kind: EncoderBinFilter): LanguageKey {
  return `encoder.kind.${kind}` as LanguageKey;
}

export function motionKey(motion: EncoderMotion): LanguageKey {
  return `encoder.motion.${motion}` as LanguageKey;
}

export function fitKey(fit: EncoderFit): LanguageKey {
  return `encoder.fit.${fit}` as LanguageKey;
}

export function transitionKey(transition: EncoderTransition): LanguageKey {
  return `encoder.transition.${transition}` as LanguageKey;
}

export function usageCount(timeline: EncoderTimeline, mediaId: string): number {
  let count = 0;
  for (const clip of timeline.clips) {
    count += clip.mediaId === mediaId ? 1 : 0;
  }
  return count;
}

export function audibleClipsAt(timeline: EncoderTimeline, ms: number): EncoderClip[] {
  return timeline.clips.filter(isAudibleAt.bind(null, timeline, ms));
}

function isAudibleAt(timeline: EncoderTimeline, ms: number, clip: EncoderClip): boolean {
  const track = trackById(timeline, clip.trackId);
  const media = mediaById(timeline, clip.mediaId);
  return (
    covers(clip, ms) &&
    track?.kind === 'audio' &&
    !track.muted &&
    media?.kind === 'audio' &&
    !media.missing
  );
}

export function unpreparedAudioIds(timeline: EncoderTimeline): string[] {
  const ids = new Set<string>();
  for (const clip of timeline.clips) {
    const media = mediaById(timeline, clip.mediaId);
    if (media?.kind === 'audio' && !media.missing && !media.peaks) {
      ids.add(media.id);
    }
  }
  return [...ids];
}

export function audioMediaIds(timeline: EncoderTimeline): string[] {
  const ids = new Set<string>();
  for (const clip of timeline.clips) {
    const media = mediaById(timeline, clip.mediaId);
    if (media?.kind === 'audio' && !media.missing) {
      ids.add(media.id);
    }
  }
  return [...ids];
}

export function narrationOf(media: EncoderMedia[]): EncoderMedia[] {
  return media.filter(isNarration);
}

function isNarration(media: EncoderMedia): boolean {
  return media.kind === 'audio' && media.source === 'audiobook' && !media.missing;
}

function numberIn(text: string): number | null {
  const found = /\d+/.exec(text);
  return found ? Number(found[0]) : null;
}

export function defaultNarration(unit: EncoderUnit, narration: EncoderMedia[]): string | null {
  const byUnit = narration.find(isOfUnit.bind(null, unit));
  const byNumber = narration.find(isNumbered.bind(null, unit));
  return (byUnit ?? byNumber)?.id ?? null;
}

function isOfUnit(unit: EncoderUnit, media: EncoderMedia): boolean {
  return media.unitId === unit.id;
}

function isNumbered(unit: EncoderUnit, media: EncoderMedia): boolean {
  return numberIn(media.name) === unit.no;
}
