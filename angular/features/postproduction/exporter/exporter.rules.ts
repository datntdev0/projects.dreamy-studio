import { ExporterClip, ExporterFrame, ExporterMedia } from '@services/models/exporter.models';
import { ExporterMediaKind } from '@services/models/exporter.models';
import { ExporterFit, ExporterMediaSource, ExporterMotion } from '@services/models/exporter.models';
import { ExporterTimeline, ExporterUnit } from '@services/models/exporter.models';
import {
  ExporterTrack,
  ExporterTrackKind,
  ExporterTransition,
} from '@services/models/exporter.models';
import { LanguageKey } from '@shared/language/language.models';

import { ExporterAddTrackOption, ExporterToolOption } from './exporter.models';
import { ExporterBinFilter, ExporterBinGroup, ExporterBinSection } from './exporter.models';
import { ExporterBrowserTab, ExporterMediaScope, ExporterZoomRange } from './exporter.models';
import { ExporterClipBox, ExporterMonitorBox, ExporterMonitorFrame } from './exporter.models';
import { ExporterMonitorLayer, ExporterMonitorVideo } from './exporter.models';
import { ExporterNarrationGroup } from './exporter.models';
import {
  ExporterRulerTick,
  ExporterSpan,
  ExporterStoryShot,
  ExporterTrackRow,
} from './exporter.models';
import { ExporterView, ExporterViewport } from './exporter.models';
import { boundRect, pictureRect } from './exporter.transform';

export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 160;
export const ZOOM_STEP = 1.5;
export const ZOOM_DEFAULT = 24;
export const TRACK_HEIGHT_LIMITS = { min: 36, max: 160, initial: 52 };
export const TAIL_SECONDS = 20;
export const SNAP_PX = 8;
export const MIN_CLIP_MS = 200;
export const STILL_MS = 4000;
export const BIN_WIDTH_LIMITS = { min: 260, max: 560, initial: 300 };
export const TIMELINE_HEIGHT_LIMITS = { min: 232, max: 960, initial: 320 };
export const TITLE_MS = 3000;
export const DISSOLVE_MS = 500;
export const TRACKS_PER_KIND_MAX = 32;
export const TRACK_NAME_MAX = 40;
export const WAVEFORM_LEVEL_MAX = 255;
export const SPEED_MIN = 0.25;
export const SPEED_MAX = 4;
export const SPEED_NORMAL = 1;

const REPEAT_MARK_MIN_PX = 6;

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const TICK_MIN_PX = 72;
const TICK_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 28800];
const TICK_DIVISIONS = 4;
const ZOOM_FLOOR_PX = 320;
const WAVE_HEIGHT = 100;
const FULL_VOLUME = 100;
const WAVE_BLEED_PX = 64;
const MOTION_GAIN = 0.12;
const PAN_GAIN = 6;

export const BIN_SOURCES: Record<ExporterMediaScope, ExporterMediaSource[]> = {
  library: ['library'],
  project: ['storybook', 'canvas', 'audiobook', 'import'],
};

export const BROWSER_TABS: ExporterBrowserTab[] = ['library', 'project', 'sequences'];

export const BIN_FILTERS: ExporterBinFilter[] = ['all', 'image', 'video', 'audio'];

export const MOTIONS: ExporterMotion[] = ['none', 'zoom-in', 'zoom-out', 'pan-left', 'pan-right'];

export const FITS: ExporterFit[] = ['cover', 'contain'];

export const TRANSITIONS: ExporterTransition[] = ['cut', 'fade', 'dissolve', 'wipe'];

export const ADD_TRACK_OPTIONS: ExporterAddTrackOption[] = [
  {
    kind: 'video',
    icon: 'film',
    labelKey: 'exporter.timeline.addVideo',
    tipKey: 'exporter.timeline.addVideoTip',
  },
  {
    kind: 'audio',
    icon: 'music',
    labelKey: 'exporter.timeline.addAudio',
    tipKey: 'exporter.timeline.addAudioTip',
  },
];

export const TOOL_OPTIONS: ExporterToolOption[] = [
  { tool: 'select', icon: 'pointer', labelKey: 'exporter.timeline.select', shortcut: 'V' },
  { tool: 'razor', icon: 'razor', labelKey: 'exporter.timeline.razor', shortcut: 'C' },
  { tool: 'stretch', icon: 'stretch', labelKey: 'exporter.timeline.stretch', shortcut: 'R' },
];

const VISUAL_KINDS: ExporterMediaKind[] = ['image', 'video', 'spectrum'];

export const MEDIA_ICONS: Record<ExporterMediaKind, string> = {
  video: 'film',
  image: 'image',
  audio: 'music',
  title: 'page',
  spectrum: 'activity',
};

export const SOURCE_ICONS: Record<ExporterMediaSource, string> = {
  storybook: 'image',
  canvas: 'nodes',
  audiobook: 'mic',
  library: 'library',
  import: 'upload',
  title: 'page',
  effect: 'spark',
};

export function defaultView(): ExporterView {
  return {
    selectedClipId: null,
    playheadMs: 0,
    pxPerSec: ZOOM_DEFAULT,
    playing: false,
    snapping: true,
    tool: 'select',
    trackHeight: TRACK_HEIGHT_LIMITS.initial,
    browserTab: 'project',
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

function zoomFloor(durationMs: number): number {
  const seconds = durationMs / SECOND + TAIL_SECONDS;
  return Math.min(ZOOM_MIN, ZOOM_FLOOR_PX / seconds);
}

export function clampZoom(pxPerSec: number, durationMs: number): number {
  return Math.min(ZOOM_MAX, Math.max(zoomFloor(durationMs), pxPerSec));
}

export function clampTrackHeight(height: number): number {
  const { min, max } = TRACK_HEIGHT_LIMITS;
  return Math.round(Math.min(max, Math.max(min, height)));
}

export function zoomRange(offset: number, visible: number, total: number): ExporterZoomRange {
  if (total <= visible || total <= 0) {
    return { start: 0, end: 1 };
  }
  const start = Math.min(offset, total - visible) / total;
  return { start, end: start + visible / total };
}

export function clipEnd(clip: ExporterClip): number {
  return clip.startMs + clip.durationMs;
}

export function timelineDuration(timeline: ExporterTimeline): number {
  let end = 0;
  for (const clip of timeline.clips) {
    end = Math.max(end, clipEnd(clip));
  }
  return end;
}

export function canvasWidth(durationMs: number, pxPerSec: number): number {
  return msToPx(durationMs + TAIL_SECONDS * SECOND, pxPerSec);
}

export function mediaById(timeline: ExporterTimeline, id: string): ExporterMedia | null {
  for (const media of timeline.media) {
    if (media.id === id) {
      return media;
    }
  }
  return null;
}

export function clipById(timeline: ExporterTimeline, id: string | null): ExporterClip | null {
  for (const clip of timeline.clips) {
    if (clip.id === id) {
      return clip;
    }
  }
  return null;
}

export function trackById(timeline: ExporterTimeline, id: string): ExporterTrack | null {
  for (const track of timeline.tracks) {
    if (track.id === id) {
      return track;
    }
  }
  return null;
}

export function trackKindOf(kind: ExporterMediaKind): ExporterTrackKind {
  return kind === 'audio' ? 'audio' : 'video';
}

export function carriesAudio(media: ExporterMedia): boolean {
  return media.kind === 'audio' || (isRetimable(media) && media.hasAudio);
}

export function fitsTrack(track: ExporterTrack, media: ExporterMedia): boolean {
  return track.kind === 'audio' ? carriesAudio(media) : media.kind !== 'audio';
}

export function isTimed(kind: ExporterMediaKind): boolean {
  return kind === 'video' || kind === 'audio';
}

export function isRetimable(media: ExporterMedia): boolean {
  return media.kind === 'video' && !media.frames;
}

export function sourceSpanMs(clip: ExporterClip): number {
  return clip.durationMs * clip.speed;
}

export function clampSpeed(speed: number): number {
  return Math.min(SPEED_MAX, Math.max(SPEED_MIN, speed));
}

export function repeatLengthMs(clip: ExporterClip, media: ExporterMedia): number {
  return Math.max(0, media.durationMs - clip.inMs) / clip.speed;
}

export function mediaMsAt(clip: ExporterClip, media: ExporterMedia, ms: number): number {
  const offset = (ms - clip.startMs) * clip.speed;
  const available = media.durationMs - clip.inMs;
  const repeats = isRetimable(media) && available > 0;
  return clip.inMs + (repeats ? offset % available : offset);
}

function repeatMarksOf(clip: ExporterClip, media: ExporterMedia, pxPerSec: number): number[] {
  const length = isRetimable(media) ? repeatLengthMs(clip, media) : 0;
  if (length <= 0 || msToPx(length, pxPerSec) < REPEAT_MARK_MIN_PX) {
    return [];
  }
  const marks: number[] = [];
  for (let at = length; at < clip.durationMs; at += length) {
    marks.push(msToPx(at, pxPerSec));
  }
  return marks;
}

function speedLabelOf(clip: ExporterClip, media: ExporterMedia): string | null {
  const retimed = isRetimable(media) && Math.abs(clip.speed - SPEED_NORMAL) > 0.001;
  return retimed ? `${Number(clip.speed.toFixed(2))}×` : null;
}

function tickStep(pxPerSec: number): number {
  for (const step of TICK_STEPS) {
    if (step * pxPerSec >= TICK_MIN_PX) {
      return step;
    }
  }
  return TICK_STEPS[TICK_STEPS.length - 1];
}

export function rulerTicks(widthPx: number, pxPerSec: number): ExporterRulerTick[] {
  const step = tickStep(pxPerSec);
  const minor = (step * pxPerSec) / TICK_DIVISIONS;
  const ticks: ExporterRulerTick[] = [];
  for (let index = 0; index * minor <= widthPx; index++) {
    const major = index % TICK_DIVISIONS === 0;
    const label = major ? shortTime((index / TICK_DIVISIONS) * step * SECOND) : null;
    ticks.push({ left: index * minor, label });
  }
  return ticks;
}

export function trackCodes(tracks: ExporterTrack[]): string[] {
  const videoCount = tracks.filter(isVideoTrack).length;
  let video = videoCount;
  let audio = 0;
  const codes: string[] = [];
  for (const track of tracks) {
    codes.push(track.kind === 'video' ? `V${video--}` : `A${++audio}`);
  }
  return codes;
}

function isVideoTrack(track: ExporterTrack): boolean {
  return track.kind === 'video';
}

export function neighborTrackIndex(
  tracks: ExporterTrack[],
  trackId: string,
  direction: -1 | 1,
): number {
  const index = tracks.findIndex(hasTrackId.bind(null, trackId));
  const neighbor = tracks[index + direction];
  return index >= 0 && neighbor?.kind === tracks[index].kind ? index + direction : -1;
}

function hasTrackId(trackId: string, track: ExporterTrack): boolean {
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

export function visibleSpan(left: number, width: number, viewport: ExporterViewport): ExporterSpan {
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

function waveRange(clip: ExporterClip, media: ExporterMedia): [number, number] {
  return [clip.inMs / media.durationMs, (clip.inMs + clip.durationMs) / media.durationMs];
}

function waveOf(clip: ExporterClip, media: ExporterMedia): string | null {
  if (!media.peaks || media.peaks.length === 0) {
    return null;
  }
  const [from, to] = waveRange(clip, media);
  return waveformPath(media.peaks, from, to);
}

function waveBoxOf(clip: ExporterClip, media: ExporterMedia): string {
  const [from, to] = waveRange(clip, media);
  return media.peaks ? waveViewBox(media.peaks, from, to) : '0 0 1 100';
}

function boxLabel(clip: ExporterClip, media: ExporterMedia): string {
  return media.kind === 'title' && clip.text ? clip.text : media.name;
}

function boxOf(
  timeline: ExporterTimeline,
  view: ExporterView,
  clip: ExporterClip,
): ExporterClipBox | null {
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
    label: boxLabel(clip, media),
    speedLabel: speedLabelOf(clip, media),
    repeatMarks: repeatMarksOf(clip, media, view.pxPerSec),
  };
}

export function mediaBackground(media: ExporterMedia): string | null {
  const source = media.thumb ?? (media.kind === 'image' ? media.url : null);
  return source ? `url("${source}")` : null;
}

export function trackRows(timeline: ExporterTimeline, view: ExporterView): ExporterTrackRow[] {
  const codes = trackCodes(timeline.tracks);
  const rows: ExporterTrackRow[] = [];
  timeline.tracks.forEach(pushRow.bind(null, rows, codes, timeline, view));
  return rows;
}

function pushRow(
  rows: ExporterTrackRow[],
  codes: string[],
  timeline: ExporterTimeline,
  view: ExporterView,
  track: ExporterTrack,
  index: number,
): void {
  const boxes: ExporterClipBox[] = [];
  for (const clip of timeline.clips) {
    const box = clip.trackId === track.id ? boxOf(timeline, view, clip) : null;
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

function covers(clip: ExporterClip, ms: number): boolean {
  return clip.startMs <= ms && ms < clipEnd(clip);
}

export function clipsAt(timeline: ExporterTimeline, ms: number): ExporterClip[] {
  return timeline.clips.filter(isCovering.bind(null, ms));
}

function isCovering(ms: number, clip: ExporterClip): boolean {
  return covers(clip, ms);
}

function motionTransform(clip: ExporterClip, progress: number): string {
  const gain = progress * MOTION_GAIN;
  const pan = progress * PAN_GAIN;
  const moves: Record<ExporterMotion, string> = {
    none: 'none',
    'zoom-in': `scale(${1 + gain})`,
    'zoom-out': `scale(${1 + MOTION_GAIN - gain})`,
    'pan-left': `scale(${1 + MOTION_GAIN}) translateX(${PAN_GAIN / 2 - pan}%)`,
    'pan-right': `scale(${1 + MOTION_GAIN}) translateX(${pan - PAN_GAIN / 2}%)`,
  };
  return moves[clip.motion];
}

function fadeOf(clip: ExporterClip, ms: number): number {
  if (clip.transition === 'cut' || clip.transitionMs <= 0) {
    return 1;
  }
  return Math.min(1, (ms - clip.startMs) / clip.transitionMs);
}

export function isVisualMedia(media: ExporterMedia | null): media is ExporterMedia {
  return media !== null && VISUAL_KINDS.includes(media.kind);
}

function isVisibleVideo(track: ExporterTrack): boolean {
  return track.kind === 'video' && !track.hidden;
}

function visibleVideoTracks(timeline: ExporterTimeline): ExporterTrack[] {
  return [...timeline.tracks].reverse().filter(isVisibleVideo);
}

function stackOrder(position: number): number {
  return (position + 1) * 2;
}

function titleOn(
  timeline: ExporterTimeline,
  ms: number,
  track: ExporterTrack,
): ExporterClip | null {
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
  timeline: ExporterTimeline,
  ms: number,
): { clip: ExporterClip; order: number } | null {
  const tracks = visibleVideoTracks(timeline);
  for (let position = tracks.length - 1; position >= 0; position--) {
    const clip = titleOn(timeline, ms, tracks[position]);
    if (clip) {
      return { clip, order: stackOrder(position) + 1 };
    }
  }
  return null;
}

function pictureSource(media: ExporterMedia): string | null {
  return media.kind === 'image' ? (media.url ?? media.thumb) : media.thumb;
}

function videoOf(
  media: ExporterMedia,
  clip: ExporterClip,
  ms: number,
): ExporterMonitorVideo | null {
  if (media.kind !== 'video' || !media.url) {
    return null;
  }
  return {
    url: media.url,
    mediaMs: mediaMsAt(clip, media, ms),
    volume: Math.min(1, clip.volume / FULL_VOLUME),
    rate: clip.speed,
  };
}

export function frameRatio(timeline: ExporterTimeline): number {
  return timeline.sequence.width / timeline.sequence.height;
}

function containsMs(ms: number, frame: ExporterFrame): boolean {
  return frame.startMs <= ms && ms < frame.endMs;
}

function endsAfter(ms: number, frame: ExporterFrame): boolean {
  return frame.endMs > ms;
}

function innerTransition(transition: ExporterTransition): ExporterTransition {
  return transition === 'cut' ? 'cut' : 'dissolve';
}

export function storyShotAt(
  clip: ExporterClip,
  frames: ExporterFrame[],
  ms: number,
): ExporterStoryShot | null {
  const index = frames.findIndex(containsMs.bind(null, clip.inMs + ms - clip.startMs));
  if (index < 0) {
    return null;
  }
  const frame = frames[index];
  const from = Math.max(frame.startMs, clip.inMs);
  const to = Math.min(frame.endMs, clip.inMs + clip.durationMs);
  const opening = index === frames.findIndex(endsAfter.bind(null, clip.inMs));
  const timing: ExporterClip = {
    ...clip,
    startMs: clip.startMs + from - clip.inMs,
    inMs: 0,
    durationMs: to - from,
  };
  if (!opening) {
    timing.transition = innerTransition(clip.transition);
    timing.transitionMs = DISSOLVE_MS;
  }
  return { timing, url: frame.url };
}

function layerOf(
  timeline: ExporterTimeline,
  ms: number,
  clip: ExporterClip,
  media: ExporterMedia,
  order: number,
): ExporterMonitorLayer | null {
  const shot = media.frames ? storyShotAt(clip, media.frames, ms) : null;
  if (media.frames && !shot) {
    return null;
  }
  const timing = shot?.timing ?? clip;
  const progress = (ms - timing.startMs) / timing.durationMs;
  return {
    clipId: clip.id,
    order,
    name: media.name,
    kind: media.kind,
    fit: clip.fit,
    source: shot?.url ?? pictureSource(media),
    video: videoOf(media, clip, ms),
    bound: boundRect(clip),
    picture: pictureRect(clip, media, frameRatio(timeline)),
    motion: motionTransform(timing, progress),
    opacity: (fadeOf(timing, ms) * clip.opacity) / FULL_VOLUME,
  };
}

function layersAt(timeline: ExporterTimeline, ms: number): ExporterMonitorLayer[] {
  const layers: ExporterMonitorLayer[] = [];
  const tracks = visibleVideoTracks(timeline);
  for (let position = 0; position < tracks.length; position++) {
    for (const clip of timeline.clips) {
      const media =
        clip.trackId === tracks[position].id && covers(clip, ms) ? mediaOf(timeline, clip) : null;
      const layer =
        isVisualMedia(media) && !media.missing
          ? layerOf(timeline, ms, clip, media, stackOrder(position))
          : null;
      if (layer) {
        layers.push(layer);
      }
    }
  }
  return layers;
}

function mediaOf(timeline: ExporterTimeline, clip: ExporterClip): ExporterMedia | null {
  return mediaById(timeline, clip.mediaId);
}

export function monitorFrame(timeline: ExporterTimeline, ms: number): ExporterMonitorFrame {
  const layers = layersAt(timeline, ms);
  const title = titleAt(timeline, ms);
  return {
    layers,
    name: layers.length > 0 ? layers[layers.length - 1].name : '',
    title: title ? title.clip.text : null,
    titleOpacity: title ? fadeOf(title.clip, ms) : 0,
    titleOrder: title?.order ?? 0,
  };
}

export function monitorBox(
  timeline: ExporterTimeline,
  clip: ExporterClip | null,
  ms: number,
): ExporterMonitorBox | null {
  const media = clip ? mediaOf(timeline, clip) : null;
  if (!clip || !isVisualMedia(media) || media.missing || !covers(clip, ms)) {
    return null;
  }
  return {
    clipId: clip.id,
    picture: pictureRect(clip, media, frameRatio(timeline)),
  };
}

function matchesBin(
  scope: ExporterMediaScope,
  filter: ExporterBinFilter,
  needle: string,
  media: ExporterMedia,
): boolean {
  if (!isBinMedia(scope, media)) {
    return false;
  }
  const kindOk = filter === 'all' || media.kind === filter;
  return kindOk && (!needle || media.name.toLocaleLowerCase().includes(needle));
}

export function binGroups(
  timeline: ExporterTimeline,
  view: ExporterView,
  scope: ExporterMediaScope,
): ExporterBinGroup[] {
  const needle = view.binQuery.trim().toLocaleLowerCase();
  const items = timeline.media.filter(matchesBin.bind(null, scope, view.binFilter, needle));
  const groups: ExporterBinGroup[] = [];
  for (const source of BIN_SOURCES[scope]) {
    const inSource = items.filter(isFromSource.bind(null, source));
    if (inSource.length > 0) {
      const sections = sectionsOf(source, inSource);
      const collapsed = scope === 'project' && view.binCollapsed.includes(source);
      groups.push({ source, labelKey: sourceKey(source), items: inSource, sections, collapsed });
    }
  }
  return groups;
}

export function isBinMedia(scope: ExporterMediaScope, media: ExporterMedia): boolean {
  return media.kind !== 'title' && BIN_SOURCES[scope].includes(media.source);
}

function sectionsOf(source: ExporterMediaSource, items: ExporterMedia[]): ExporterBinSection[] {
  if (source !== 'audiobook') {
    return [{ label: null, items }];
  }
  return groupByLabel(items).map(sectionFrom);
}

function sectionFrom(group: ExporterNarrationGroup): ExporterBinSection {
  return { label: group.label, items: group.items };
}

function groupByLabel(items: ExporterMedia[]): ExporterNarrationGroup[] {
  const groups = new Map<string, ExporterMedia[]>();
  for (const media of items) {
    groups.set(media.group, [...(groups.get(media.group) ?? []), media]);
  }
  return [...groups].map(narrationGroupOf);
}

function narrationGroupOf([label, items]: [string, ExporterMedia[]]): ExporterNarrationGroup {
  return { label, items };
}

function isFromSource(source: ExporterMediaSource, media: ExporterMedia): boolean {
  return media.source === source;
}

export function browserTabKey(tab: ExporterBrowserTab): LanguageKey {
  return `exporter.browser.${tab}` as LanguageKey;
}

export function sourceKey(source: ExporterMediaSource): LanguageKey {
  return `exporter.source.${source}` as LanguageKey;
}

export function kindKey(kind: ExporterBinFilter): LanguageKey {
  return `exporter.kind.${kind}` as LanguageKey;
}

export function motionKey(motion: ExporterMotion): LanguageKey {
  return `exporter.motion.${motion}` as LanguageKey;
}

export function fitKey(fit: ExporterFit): LanguageKey {
  return `exporter.fit.${fit}` as LanguageKey;
}

export function transitionKey(transition: ExporterTransition): LanguageKey {
  return `exporter.transition.${transition}` as LanguageKey;
}

export function usageCount(timeline: ExporterTimeline, mediaId: string): number {
  let count = 0;
  for (const clip of timeline.clips) {
    count += clip.mediaId === mediaId ? 1 : 0;
  }
  return count;
}

export function audibleClipsAt(timeline: ExporterTimeline, ms: number): ExporterClip[] {
  return timeline.clips.filter(isAudibleAt.bind(null, timeline, ms));
}

function isAudibleAt(timeline: ExporterTimeline, ms: number, clip: ExporterClip): boolean {
  const track = trackById(timeline, clip.trackId);
  const media = mediaById(timeline, clip.mediaId);
  return (
    covers(clip, ms) &&
    track?.kind === 'audio' &&
    !track.muted &&
    !!media &&
    !media.missing &&
    carriesAudio(media)
  );
}

function soundMedia(timeline: ExporterTimeline, clip: ExporterClip): ExporterMedia | null {
  const track = trackById(timeline, clip.trackId);
  const media = mediaById(timeline, clip.mediaId);
  return track?.kind === 'audio' && media && !media.missing && carriesAudio(media) ? media : null;
}

export function unpreparedAudioIds(timeline: ExporterTimeline): string[] {
  const ids = new Set<string>();
  for (const clip of timeline.clips) {
    const media = soundMedia(timeline, clip);
    if (media && !media.peaks) {
      ids.add(media.id);
    }
  }
  return [...ids];
}

export function audioMediaIds(timeline: ExporterTimeline): string[] {
  const ids = new Set<string>();
  for (const clip of timeline.clips) {
    const media = soundMedia(timeline, clip);
    if (media) {
      ids.add(media.id);
    }
  }
  return [...ids];
}

export function narrationOf(media: ExporterMedia[]): ExporterMedia[] {
  return media.filter(isNarration);
}

export function storybookOf(unit: ExporterUnit, media: ExporterMedia[]): ExporterMedia | null {
  return media.filter(isOfUnit.bind(null, unit)).find(isStorybook) ?? null;
}

function isStorybook(media: ExporterMedia): boolean {
  return media.source === 'storybook';
}

function isNarration(media: ExporterMedia): boolean {
  return media.kind === 'audio' && media.source === 'audiobook' && !media.missing;
}

function numberIn(text: string): number | null {
  const found = /\d+/.exec(text);
  return found ? Number(found[0]) : null;
}

export function defaultNarration(unit: ExporterUnit, narration: ExporterMedia[]): string | null {
  const byUnit = narration.find(isOfUnit.bind(null, unit));
  const byNumber = narration.find(isNumbered.bind(null, unit));
  return (byUnit ?? byNumber)?.id ?? null;
}

function isOfUnit(unit: ExporterUnit, media: ExporterMedia): boolean {
  return media.unitId === unit.id;
}

function isNumbered(unit: ExporterUnit, media: ExporterMedia): boolean {
  return numberIn(media.name) === unit.no;
}
