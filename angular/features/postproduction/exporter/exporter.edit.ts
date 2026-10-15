import { ExporterClip, ExporterMedia, ExporterSequence } from '@services/models/exporter.models';
import {
  ExporterTimeline,
  ExporterTrack,
  ExporterTrackKind,
} from '@services/models/exporter.models';

import { ExporterClipDrag, ExporterClipEdge, ExporterDropSlot } from './exporter.models';
import { carriesAudio, clampSpeed, clipById, clipEnd, fitsTrack } from './exporter.rules';
import { isRetimable, isTimed } from './exporter.rules';
import { mediaById, mediaMsAt, MIN_CLIP_MS, sourceSpanMs, STILL_MS } from './exporter.rules';
import { SPEED_MAX, SPEED_MIN, SPEED_NORMAL } from './exporter.rules';
import { TITLE_MS, TRACK_NAME_MAX, TRACKS_PER_KIND_MAX } from './exporter.rules';
import { neighborTrackIndex, trackById, trackKindOf } from './exporter.rules';
import { OVERLAY_SCALE, SCALE_DEFAULT } from './exporter.transform';

interface Gap {
  from: number;
  to: number;
}

const SOUND_VOLUME = 100;

function stamped(timeline: ExporterTimeline, clips: ExporterClip[]): ExporterTimeline {
  return { ...timeline, clips, updatedAt: new Date().toISOString() };
}

function byStart(a: ExporterClip, b: ExporterClip): number {
  return a.startMs - b.startMs;
}

export function nextClipId(timeline: ExporterTimeline): string {
  let max = 0;
  for (const clip of timeline.clips) {
    max = Math.max(max, Number(clip.id.replace(/\D/g, '')) || 0);
  }
  return `c${max + 1}`;
}

function siblings(timeline: ExporterTimeline, trackId: string, exceptId: string): ExporterClip[] {
  const result: ExporterClip[] = [];
  for (const clip of timeline.clips) {
    if (clip.trackId === trackId && clip.id !== exceptId) {
      result.push(clip);
    }
  }
  return result.sort(byStart);
}

function gapAround(clips: ExporterClip[], origin: ExporterClip): Gap {
  let from = 0;
  let to = Number.POSITIVE_INFINITY;
  for (const clip of clips) {
    if (clipEnd(clip) <= origin.startMs) {
      from = Math.max(from, clipEnd(clip));
    } else if (clip.startMs >= clipEnd(origin)) {
      to = Math.min(to, clip.startMs);
    }
  }
  return { from, to };
}

export function snapTo(ms: number, points: number[], thresholdMs: number): number {
  let best = ms;
  let distance = thresholdMs;
  for (const point of points) {
    const delta = Math.abs(point - ms);
    if (delta < distance) {
      best = point;
      distance = delta;
    }
  }
  return best;
}

export function snapPoints(
  timeline: ExporterTimeline,
  exceptId: string,
  playheadMs: number,
): number[] {
  const points = [0, playheadMs];
  for (const clip of timeline.clips) {
    if (clip.id !== exceptId) {
      points.push(clip.startMs, clipEnd(clip));
    }
  }
  return points;
}

function replaceClip(timeline: ExporterTimeline, next: ExporterClip): ExporterTimeline {
  return stamped(timeline, timeline.clips.map(swapClip.bind(null, next)));
}

function swapClip(next: ExporterClip, clip: ExporterClip): ExporterClip {
  return clip.id === next.id ? next : clip;
}

function movedClip(origin: ExporterClip, gap: Gap, startMs: number): ExporterClip {
  const max = gap.to - origin.durationMs;
  return { ...origin, startMs: Math.round(Math.max(gap.from, Math.min(max, startMs))) };
}

function trimmedStart(
  origin: ExporterClip,
  gap: Gap,
  startMs: number,
  timed: boolean,
): ExporterClip {
  const reach = origin.inMs / origin.speed;
  const floor = timed ? Math.max(gap.from, origin.startMs - reach) : gap.from;
  const start = Math.round(Math.max(floor, Math.min(clipEnd(origin) - MIN_CLIP_MS, startMs)));
  const shift = start - origin.startMs;
  return {
    ...origin,
    startMs: start,
    inMs: Math.max(0, Math.round(origin.inMs + shift * origin.speed)),
    durationMs: origin.durationMs - shift,
  };
}

function trimmedEnd(origin: ExporterClip, gap: Gap, endMs: number, limitMs: number): ExporterClip {
  const reach = (limitMs - origin.inMs) / origin.speed;
  const ceiling = Math.min(gap.to, origin.startMs + reach);
  const end = Math.round(Math.max(origin.startMs + MIN_CLIP_MS, Math.min(ceiling, endMs)));
  return { ...origin, durationMs: end - origin.startMs };
}

function retimed(origin: ExporterClip, startMs: number, durationMs: number): ExporterClip {
  const durationRounded = Math.round(durationMs);
  const speed = clampSpeed(sourceSpanMs(origin) / durationRounded);
  return { ...origin, startMs: Math.round(startMs), durationMs: durationRounded, speed };
}

function stretchBounds(origin: ExporterClip, room: number): { shortest: number; longest: number } {
  const span = sourceSpanMs(origin);
  return {
    shortest: Math.max(MIN_CLIP_MS, span / SPEED_MAX),
    longest: Math.min(room, span / SPEED_MIN),
  };
}

function stretchedStart(origin: ExporterClip, gap: Gap, startMs: number): ExporterClip {
  const end = clipEnd(origin);
  const { shortest, longest } = stretchBounds(origin, end - gap.from);
  const duration = Math.max(shortest, Math.min(longest, end - startMs));
  return retimed(origin, end - duration, duration);
}

function stretchedEnd(origin: ExporterClip, gap: Gap, endMs: number): ExporterClip {
  const { shortest, longest } = stretchBounds(origin, gap.to - origin.startMs);
  const duration = Math.max(shortest, Math.min(longest, endMs - origin.startMs));
  return retimed(origin, origin.startMs, duration);
}

function edgeFor(edge: ExporterClipEdge, media: ExporterMedia): ExporterClipEdge {
  if (isRetimable(media)) {
    return edge;
  }
  if (edge === 'stretch-start') {
    return 'start';
  }
  return edge === 'stretch-end' ? 'end' : edge;
}

function resizedClip(
  timeline: ExporterTimeline,
  drag: ExporterClipDrag,
  media: ExporterMedia,
  deltaMs: number,
  snap: (ms: number) => number,
): ExporterClip | null {
  const origin = drag.origin;
  const gap = gapAround(siblings(timeline, origin.trackId, origin.id), origin);
  const timed = isTimed(media.kind);
  const edge = edgeFor(drag.edge, media);
  const limit = timed && !isRetimable(media) ? media.durationMs : Number.POSITIVE_INFINITY;
  const startMs = snap(origin.startMs + deltaMs);
  const endMs = snap(clipEnd(origin) + deltaMs);
  switch (edge) {
    case 'start':
      return trimmedStart(origin, gap, startMs, timed);
    case 'end':
      return trimmedEnd(origin, gap, endMs, limit);
    case 'stretch-start':
      return stretchedStart(origin, gap, startMs);
    case 'stretch-end':
      return stretchedEnd(origin, gap, endMs);
    default:
      return null;
  }
}

export function dragClip(
  timeline: ExporterTimeline,
  drag: ExporterClipDrag,
  deltaMs: number,
  snap: (ms: number) => number,
  targetTrackId: string | null,
): ExporterTimeline {
  const origin = drag.origin;
  const media = mediaById(timeline, origin.mediaId);
  if (!media) {
    return timeline;
  }
  const resized = resizedClip(timeline, drag, media, deltaMs, snap);
  if (resized) {
    return replaceClip(timeline, resized);
  }
  const gap = gapAround(siblings(timeline, origin.trackId, origin.id), origin);
  const start = snapMove(origin, deltaMs, snap);
  const hovered = targetTrackId ?? clipById(timeline, origin.id)?.trackId ?? origin.trackId;
  return replaceClip(timeline, movedAcross(timeline, origin, media, hovered, start, gap));
}

function movedAcross(
  timeline: ExporterTimeline,
  origin: ExporterClip,
  media: ExporterMedia,
  hoveredId: string,
  start: number,
  gap: Gap,
): ExporterClip {
  const target = hoveredId === origin.trackId ? null : trackById(timeline, hoveredId);
  const source = trackById(timeline, origin.trackId);
  if (!target || target.locked || target.kind !== source?.kind || !fitsTrack(target, media)) {
    return movedClip(origin, gap, start);
  }
  const startMs = Math.round(Math.max(0, start));
  const occupied = siblings(timeline, target.id, origin.id);
  if (freeStart(occupied, startMs, origin.durationMs) !== startMs) {
    return movedClip(origin, gap, start);
  }
  return { ...origin, trackId: target.id, startMs };
}

function snapMove(origin: ExporterClip, deltaMs: number, snap: (ms: number) => number): number {
  const start = origin.startMs + deltaMs;
  const snappedStart = snap(start);
  if (snappedStart !== start) {
    return snappedStart;
  }
  const end = start + origin.durationMs;
  return snap(end) - origin.durationMs;
}

export function splitClip(
  timeline: ExporterTimeline,
  clipId: string,
  ms: number,
): ExporterTimeline {
  const clip = clipById(timeline, clipId);
  if (!clip || ms - clip.startMs < MIN_CLIP_MS || clipEnd(clip) - ms < MIN_CLIP_MS) {
    return timeline;
  }
  const media = mediaById(timeline, clip.mediaId);
  const head = { ...clip, durationMs: ms - clip.startMs };
  const tail: ExporterClip = {
    ...clip,
    id: nextClipId(timeline),
    startMs: ms,
    inMs: Math.round(media ? mediaMsAt(clip, media, ms) : clip.inMs + head.durationMs),
    durationMs: clip.durationMs - head.durationMs,
    transition: 'cut',
  };
  const clips = timeline.clips.map(swapClip.bind(null, head));
  return stamped(timeline, [...clips, tail]);
}

export function removeClip(
  timeline: ExporterTimeline,
  clipId: string,
  ripple: boolean,
): ExporterTimeline {
  const removed = clipById(timeline, clipId);
  if (!removed) {
    return timeline;
  }
  const clips: ExporterClip[] = [];
  for (const clip of timeline.clips) {
    if (clip.id === clipId) {
      continue;
    }
    const shift = ripple && clip.trackId === removed.trackId && clip.startMs >= clipEnd(removed);
    clips.push(shift ? { ...clip, startMs: clip.startMs - removed.durationMs } : clip);
  }
  return stamped(timeline, clips);
}

function defaultDuration(media: ExporterMedia): number {
  if (media.kind === 'title') {
    return TITLE_MS;
  }
  return isTimed(media.kind) ? media.durationMs : STILL_MS;
}

function freeStart(clips: ExporterClip[], startMs: number, durationMs: number): number {
  let start = startMs;
  for (const clip of clips) {
    if (start < clipEnd(clip) && clip.startMs < start + durationMs) {
      start = clipEnd(clip);
    }
  }
  return start;
}

function isBottomVideoTrack(timeline: ExporterTimeline, trackId: string): boolean {
  const videoTracks = timeline.tracks.filter(isVideoTrack);
  return videoTracks[videoTracks.length - 1]?.id === trackId;
}

function isVideoTrack(track: ExporterTrack): boolean {
  return track.kind === 'video';
}

function isStandaloneImage(media: ExporterMedia): boolean {
  return media.kind === 'image' && (media.source === 'library' || media.source === 'import');
}

function pictureDefaults(
  timeline: ExporterTimeline,
  media: ExporterMedia,
  trackId: string,
): Pick<ExporterClip, 'scale' | 'fit' | 'motion'> {
  if (isStandaloneImage(media) && !isBottomVideoTrack(timeline, trackId)) {
    return { scale: OVERLAY_SCALE, fit: 'contain', motion: 'none' };
  }
  return {
    scale: SCALE_DEFAULT,
    fit: 'cover',
    motion: media.kind === 'image' ? 'zoom-in' : 'none',
  };
}

export function canPlace(track: ExporterTrack, media: ExporterMedia): boolean {
  return !track.locked && !media.missing && fitsTrack(track, media);
}

export function dropSlot(
  timeline: ExporterTimeline,
  mediaId: string,
  trackId: string,
  startMs: number,
): ExporterDropSlot | null {
  const media = mediaById(timeline, mediaId);
  const track = trackById(timeline, trackId);
  if (!media || !track || !canPlace(track, media)) {
    return null;
  }
  const durationMs = defaultDuration(media);
  const placed = siblings(timeline, trackId, '');
  return { startMs: Math.round(freeStart(placed, Math.max(0, startMs), durationMs)), durationMs };
}

export function insertMedia(
  timeline: ExporterTimeline,
  mediaId: string,
  trackId: string,
  startMs: number,
): { timeline: ExporterTimeline; clipId: string | null } {
  const media = mediaById(timeline, mediaId);
  const slot = dropSlot(timeline, mediaId, trackId, startMs);
  if (!media || !slot) {
    return { timeline, clipId: null };
  }
  const clip: ExporterClip = {
    id: nextClipId(timeline),
    trackId,
    mediaId,
    startMs: slot.startMs,
    inMs: 0,
    durationMs: slot.durationMs,
    speed: SPEED_NORMAL,
    volume: media.kind === 'audio' ? 100 : 0,
    opacity: 100,
    x: 0,
    y: 0,
    ...pictureDefaults(timeline, media, trackId),
    transition: 'cut',
    transitionMs: 500,
    text: media.kind === 'title' ? media.name : '',
  };
  return { timeline: stamped(timeline, [...timeline.clips, clip]), clipId: clip.id };
}

function audioHostFor(timeline: ExporterTimeline, clip: ExporterClip): string | null {
  for (const track of timeline.tracks) {
    const placed = siblings(timeline, track.id, '');
    const free = freeStart(placed, clip.startMs, clip.durationMs) === clip.startMs;
    if (track.kind === 'audio' && !track.locked && free) {
      return track.id;
    }
  }
  return null;
}

export function addLinkedAudio(
  timeline: ExporterTimeline,
  clipId: string,
  trackName: string,
): ExporterTimeline {
  const clip = clipById(timeline, clipId);
  const media = clip ? mediaById(timeline, clip.mediaId) : null;
  const track = clip ? trackById(timeline, clip.trackId) : null;
  if (!clip || !media || track?.kind !== 'video' || !carriesAudio(media)) {
    return timeline;
  }
  const hostId = audioHostFor(timeline, clip);
  const base = hostId ? timeline : addTrack(timeline, 'audio', trackName);
  const trackId = hostId ?? newTrackId(timeline, 'audio');
  if (!trackById(base, trackId)) {
    return timeline;
  }
  const audio: ExporterClip = {
    ...clip,
    id: nextClipId(base),
    trackId,
    volume: SOUND_VOLUME,
    transition: 'cut',
  };
  return stamped(base, [...base.clips, audio]);
}

export function firstTrackFor(
  timeline: ExporterTimeline,
  media: ExporterMedia,
): ExporterTrack | null {
  const kind = trackKindOf(media.kind);
  const candidates = timeline.tracks.filter(isUnlockedOf.bind(null, kind));
  if (candidates.length === 0) {
    return null;
  }
  return media.kind === 'title' ? candidates[0] : candidates[candidates.length - 1];
}

function isUnlockedOf(kind: ExporterTrack['kind'], track: ExporterTrack): boolean {
  return track.kind === kind && !track.locked;
}

export function patchClip(
  timeline: ExporterTimeline,
  clipId: string,
  patch: Partial<ExporterClip>,
): ExporterTimeline {
  const clip = clipById(timeline, clipId);
  return clip ? replaceClip(timeline, { ...clip, ...patch, id: clip.id }) : timeline;
}

export function setClipSpeed(
  timeline: ExporterTimeline,
  clipId: string,
  speed: number,
): ExporterTimeline {
  const clip = clipById(timeline, clipId);
  const media = clip ? mediaById(timeline, clip.mediaId) : null;
  if (!clip || !media || !isRetimable(media)) {
    return timeline;
  }
  const gap = gapAround(siblings(timeline, clip.trackId, clip.id), clip);
  const wanted = Math.round(sourceSpanMs(clip) / clampSpeed(speed));
  const duration = Math.max(MIN_CLIP_MS, Math.min(wanted, gap.to - clip.startMs));
  return replaceClip(timeline, retimed(clip, clip.startMs, duration));
}

export function patchTrack(
  timeline: ExporterTimeline,
  trackId: string,
  patch: Partial<ExporterTrack>,
): ExporterTimeline {
  const tracks = timeline.tracks.map(swapTrack.bind(null, trackId, patch));
  return { ...timeline, tracks, updatedAt: new Date().toISOString() };
}

function swapTrack(
  trackId: string,
  patch: Partial<ExporterTrack>,
  track: ExporterTrack,
): ExporterTrack {
  return track.id === trackId ? { ...track, ...patch, id: track.id } : track;
}

function trackPrefix(kind: ExporterTrackKind): string {
  return kind === 'video' ? 'v' : 'a';
}

export function newTrackId(timeline: ExporterTimeline, kind: ExporterTrackKind): string {
  return `${trackPrefix(kind)}${nextTrackNumber(timeline, kind)}`;
}

export function nextTrackNumber(timeline: ExporterTimeline, kind: ExporterTrackKind): number {
  const prefix = trackPrefix(kind);
  let max = 0;
  for (const track of timeline.tracks) {
    const found = track.id.startsWith(prefix) ? /^\d+$/.exec(track.id.slice(prefix.length)) : null;
    max = Math.max(max, found ? Number(found[0]) : 0);
  }
  return max + 1;
}

function isOfKind(kind: ExporterTrackKind, track: ExporterTrack): boolean {
  return track.kind === kind;
}

export function canAddTrack(timeline: ExporterTimeline, kind: ExporterTrackKind): boolean {
  return timeline.tracks.filter(isOfKind.bind(null, kind)).length < TRACKS_PER_KIND_MAX;
}

function insertionIndex(timeline: ExporterTimeline, kind: ExporterTrackKind): number {
  if (kind === 'video') {
    return Math.max(0, timeline.tracks.findIndex(isOfKind.bind(null, kind)));
  }
  let after = timeline.tracks.length;
  for (let index = 0; index < timeline.tracks.length; index++) {
    after = timeline.tracks[index].kind === kind ? index + 1 : after;
  }
  return after;
}

export function addTrack(
  timeline: ExporterTimeline,
  kind: ExporterTrackKind,
  name: string,
): ExporterTimeline {
  if (!canAddTrack(timeline, kind)) {
    return timeline;
  }
  const track: ExporterTrack = {
    id: newTrackId(timeline, kind),
    kind,
    name,
    muted: false,
    locked: false,
    hidden: false,
  };
  const tracks = [...timeline.tracks];
  tracks.splice(insertionIndex(timeline, kind), 0, track);
  return { ...timeline, tracks, updatedAt: new Date().toISOString() };
}

export function trackClipCount(timeline: ExporterTimeline, trackId: string): number {
  return timeline.clips.filter(isOnTrack.bind(null, trackId)).length;
}

function isOnTrack(trackId: string, clip: ExporterClip): boolean {
  return clip.trackId === trackId;
}

export function removeTrack(timeline: ExporterTimeline, trackId: string): ExporterTimeline {
  if (!trackById(timeline, trackId)) {
    return timeline;
  }
  return {
    ...timeline,
    tracks: timeline.tracks.filter(isOtherTrack.bind(null, trackId)),
    clips: timeline.clips.filter(isOtherClipTrack.bind(null, trackId)),
    updatedAt: new Date().toISOString(),
  };
}

function isOtherTrack(trackId: string, track: ExporterTrack): boolean {
  return track.id !== trackId;
}

function isOtherClipTrack(trackId: string, clip: ExporterClip): boolean {
  return clip.trackId !== trackId;
}

export function moveTrack(
  timeline: ExporterTimeline,
  trackId: string,
  direction: -1 | 1,
): ExporterTimeline {
  const target = neighborTrackIndex(timeline.tracks, trackId, direction);
  if (target < 0) {
    return timeline;
  }
  const tracks = [...timeline.tracks];
  const index = target - direction;
  [tracks[index], tracks[target]] = [tracks[target], tracks[index]];
  return { ...timeline, tracks, updatedAt: new Date().toISOString() };
}

export function renameTrack(
  timeline: ExporterTimeline,
  trackId: string,
  name: string,
): ExporterTimeline {
  const next = name.trim().slice(0, TRACK_NAME_MAX);
  const track = trackById(timeline, trackId);
  return track && next && next !== track.name
    ? patchTrack(timeline, trackId, { name: next })
    : timeline;
}

export function emptyTimeline(
  media: ExporterMedia[],
  videoName: string,
  audioName: string,
): ExporterTimeline {
  const track = { muted: false, locked: false, hidden: false };
  return {
    sequence: { width: 1920, height: 1080, fps: 24, sampleRate: 48000 },
    media,
    tracks: [
      { id: 'v1', kind: 'video', name: videoName, ...track },
      { id: 'a1', kind: 'audio', name: audioName, ...track },
    ],
    clips: [],
    updatedAt: new Date().toISOString(),
  };
}

export function patchSequence(
  timeline: ExporterTimeline,
  patch: Partial<ExporterSequence>,
): ExporterTimeline {
  return {
    ...timeline,
    sequence: { ...timeline.sequence, ...patch },
    updatedAt: new Date().toISOString(),
  };
}

export function isLockedClip(timeline: ExporterTimeline, clip: ExporterClip): boolean {
  return trackById(timeline, clip.trackId)?.locked ?? true;
}
