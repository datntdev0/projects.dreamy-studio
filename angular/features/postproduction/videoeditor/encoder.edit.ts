import { EncoderClip, EncoderMedia, EncoderSequence } from '@services/models/encoder.models';
import { EncoderTimeline, EncoderTrack, EncoderTrackKind } from '@services/models/encoder.models';

import { EncoderClipDrag, EncoderDropSlot } from './encoder.models';
import { clipById, clipEnd, isTimed, mediaById, MIN_CLIP_MS, STILL_MS } from './encoder.rules';
import { TITLE_MS, TRACK_NAME_MAX, TRACKS_PER_KIND_MAX } from './encoder.rules';
import { neighborTrackIndex, trackById, trackKindOf } from './encoder.rules';
import { defaultSpectrum, SPECTRUM_MEDIA_ID } from './encoder.spectrum';
import { OVERLAY_SCALE, SCALE_DEFAULT } from './encoder.transform';

interface Gap {
  from: number;
  to: number;
}

function stamped(timeline: EncoderTimeline, clips: EncoderClip[]): EncoderTimeline {
  return { ...timeline, clips, updatedAt: new Date().toISOString() };
}

function byStart(a: EncoderClip, b: EncoderClip): number {
  return a.startMs - b.startMs;
}

export function nextClipId(timeline: EncoderTimeline): string {
  let max = 0;
  for (const clip of timeline.clips) {
    max = Math.max(max, Number(clip.id.replace(/\D/g, '')) || 0);
  }
  return `c${max + 1}`;
}

function siblings(timeline: EncoderTimeline, trackId: string, exceptId: string): EncoderClip[] {
  const result: EncoderClip[] = [];
  for (const clip of timeline.clips) {
    if (clip.trackId === trackId && clip.id !== exceptId) {
      result.push(clip);
    }
  }
  return result.sort(byStart);
}

function gapAround(clips: EncoderClip[], origin: EncoderClip): Gap {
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
  timeline: EncoderTimeline,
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

function replaceClip(timeline: EncoderTimeline, next: EncoderClip): EncoderTimeline {
  return stamped(timeline, timeline.clips.map(swapClip.bind(null, next)));
}

function swapClip(next: EncoderClip, clip: EncoderClip): EncoderClip {
  return clip.id === next.id ? next : clip;
}

function movedClip(origin: EncoderClip, gap: Gap, startMs: number): EncoderClip {
  const max = gap.to - origin.durationMs;
  return { ...origin, startMs: Math.round(Math.max(gap.from, Math.min(max, startMs))) };
}

function trimmedStart(origin: EncoderClip, gap: Gap, startMs: number, timed: boolean): EncoderClip {
  const floor = timed ? Math.max(gap.from, origin.startMs - origin.inMs) : gap.from;
  const start = Math.round(Math.max(floor, Math.min(clipEnd(origin) - MIN_CLIP_MS, startMs)));
  const shift = start - origin.startMs;
  return {
    ...origin,
    startMs: start,
    inMs: origin.inMs + shift,
    durationMs: origin.durationMs - shift,
  };
}

function trimmedEnd(origin: EncoderClip, gap: Gap, endMs: number, limitMs: number): EncoderClip {
  const ceiling = Math.min(gap.to, origin.startMs + limitMs - origin.inMs);
  const end = Math.round(Math.max(origin.startMs + MIN_CLIP_MS, Math.min(ceiling, endMs)));
  return { ...origin, durationMs: end - origin.startMs };
}

export function dragClip(
  timeline: EncoderTimeline,
  drag: EncoderClipDrag,
  deltaMs: number,
  snap: (ms: number) => number,
  targetTrackId: string | null,
): EncoderTimeline {
  const origin = drag.origin;
  const media = mediaById(timeline, origin.mediaId);
  if (!media) {
    return timeline;
  }
  const gap = gapAround(siblings(timeline, origin.trackId, origin.id), origin);
  const timed = isTimed(media.kind);
  if (drag.edge === 'start') {
    return replaceClip(timeline, trimmedStart(origin, gap, snap(origin.startMs + deltaMs), timed));
  }
  if (drag.edge === 'end') {
    const limit = timed ? media.durationMs : Number.POSITIVE_INFINITY;
    return replaceClip(timeline, trimmedEnd(origin, gap, snap(clipEnd(origin) + deltaMs), limit));
  }
  const start = snapMove(origin, deltaMs, snap);
  const hovered = targetTrackId ?? clipById(timeline, origin.id)?.trackId ?? origin.trackId;
  return replaceClip(timeline, movedAcross(timeline, origin, media, hovered, start, gap));
}

function movedAcross(
  timeline: EncoderTimeline,
  origin: EncoderClip,
  media: EncoderMedia,
  hoveredId: string,
  start: number,
  gap: Gap,
): EncoderClip {
  const target = hoveredId === origin.trackId ? null : trackById(timeline, hoveredId);
  if (!target || target.locked || target.kind !== trackKindOf(media.kind)) {
    return movedClip(origin, gap, start);
  }
  const startMs = Math.round(Math.max(0, start));
  const occupied = siblings(timeline, target.id, origin.id);
  if (freeStart(occupied, startMs, origin.durationMs) !== startMs) {
    return movedClip(origin, gap, start);
  }
  return { ...origin, trackId: target.id, startMs };
}

function snapMove(origin: EncoderClip, deltaMs: number, snap: (ms: number) => number): number {
  const start = origin.startMs + deltaMs;
  const snappedStart = snap(start);
  if (snappedStart !== start) {
    return snappedStart;
  }
  const end = start + origin.durationMs;
  return snap(end) - origin.durationMs;
}

export function splitClip(timeline: EncoderTimeline, clipId: string, ms: number): EncoderTimeline {
  const clip = clipById(timeline, clipId);
  if (!clip || ms - clip.startMs < MIN_CLIP_MS || clipEnd(clip) - ms < MIN_CLIP_MS) {
    return timeline;
  }
  const head = { ...clip, durationMs: ms - clip.startMs };
  const tail: EncoderClip = {
    ...clip,
    id: nextClipId(timeline),
    startMs: ms,
    inMs: clip.inMs + head.durationMs,
    durationMs: clip.durationMs - head.durationMs,
    transition: 'cut',
  };
  const clips = timeline.clips.map(swapClip.bind(null, head));
  return stamped(timeline, [...clips, tail]);
}

export function removeClip(
  timeline: EncoderTimeline,
  clipId: string,
  ripple: boolean,
): EncoderTimeline {
  const removed = clipById(timeline, clipId);
  if (!removed) {
    return timeline;
  }
  const clips: EncoderClip[] = [];
  for (const clip of timeline.clips) {
    if (clip.id === clipId) {
      continue;
    }
    const shift = ripple && clip.trackId === removed.trackId && clip.startMs >= clipEnd(removed);
    clips.push(shift ? { ...clip, startMs: clip.startMs - removed.durationMs } : clip);
  }
  return stamped(timeline, clips);
}

function defaultDuration(media: EncoderMedia): number {
  if (media.kind === 'title') {
    return TITLE_MS;
  }
  return isTimed(media.kind) ? media.durationMs : STILL_MS;
}

function freeStart(clips: EncoderClip[], startMs: number, durationMs: number): number {
  let start = startMs;
  for (const clip of clips) {
    if (start < clipEnd(clip) && clip.startMs < start + durationMs) {
      start = clipEnd(clip);
    }
  }
  return start;
}

function isBottomVideoTrack(timeline: EncoderTimeline, trackId: string): boolean {
  const videoTracks = timeline.tracks.filter(isVideoTrack);
  return videoTracks[videoTracks.length - 1]?.id === trackId;
}

function isVideoTrack(track: EncoderTrack): boolean {
  return track.kind === 'video';
}

function isStandaloneImage(media: EncoderMedia): boolean {
  return media.kind === 'image' && (media.source === 'library' || media.source === 'import');
}

function pictureDefaults(
  timeline: EncoderTimeline,
  media: EncoderMedia,
  trackId: string,
): Pick<EncoderClip, 'scale' | 'fit' | 'motion'> {
  if (isStandaloneImage(media) && !isBottomVideoTrack(timeline, trackId)) {
    return { scale: OVERLAY_SCALE, fit: 'contain', motion: 'none' };
  }
  return {
    scale: SCALE_DEFAULT,
    fit: 'cover',
    motion: media.kind === 'image' ? 'zoom-in' : 'none',
  };
}

export function canPlace(track: EncoderTrack, media: EncoderMedia): boolean {
  return !track.locked && !media.missing && track.kind === trackKindOf(media.kind);
}

export function dropSlot(
  timeline: EncoderTimeline,
  mediaId: string,
  trackId: string,
  startMs: number,
): EncoderDropSlot | null {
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
  timeline: EncoderTimeline,
  mediaId: string,
  trackId: string,
  startMs: number,
): { timeline: EncoderTimeline; clipId: string | null } {
  const media = mediaById(timeline, mediaId);
  const slot = dropSlot(timeline, mediaId, trackId, startMs);
  if (!media || !slot) {
    return { timeline, clipId: null };
  }
  const clip: EncoderClip = {
    id: nextClipId(timeline),
    trackId,
    mediaId,
    startMs: slot.startMs,
    inMs: 0,
    durationMs: slot.durationMs,
    volume: media.kind === 'audio' ? 100 : 0,
    opacity: 100,
    x: 0,
    y: 0,
    ...pictureDefaults(timeline, media, trackId),
    transition: 'cut',
    transitionMs: 500,
    text: media.kind === 'title' ? media.name : '',
    ...spectrumDefaults(timeline, media),
  };
  return { timeline: stamped(timeline, [...timeline.clips, clip]), clipId: clip.id };
}

function spectrumDefaults(
  timeline: EncoderTimeline,
  media: EncoderMedia,
): Pick<EncoderClip, 'spectrum'> {
  if (media.kind !== 'spectrum') {
    return {};
  }
  const audio = timeline.tracks.find(isOfKind.bind(null, 'audio'));
  return { spectrum: defaultSpectrum(audio?.id ?? '') };
}

function clipsOnTrack(timeline: EncoderTimeline, trackId: string): EncoderClip[] {
  return timeline.clips.filter(isOnTrack.bind(null, trackId));
}

export function canCreateSpectrum(timeline: EncoderTimeline, audioTrackId: string): boolean {
  const track = trackById(timeline, audioTrackId);
  const media = mediaById(timeline, SPECTRUM_MEDIA_ID);
  return (
    track?.kind === 'audio' &&
    !!media &&
    !media.missing &&
    clipsOnTrack(timeline, audioTrackId).length > 0 &&
    canAddTrack(timeline, 'video')
  );
}

export function createSpectrumTrack(
  timeline: EncoderTimeline,
  audioTrackId: string,
  name: string,
): { timeline: EncoderTimeline; clipId: string | null } {
  if (!canCreateSpectrum(timeline, audioTrackId)) {
    return { timeline, clipId: null };
  }
  const sources = clipsOnTrack(timeline, audioTrackId);
  const startMs = Math.min(...sources.map(startOf));
  const endMs = Math.max(...sources.map(clipEnd));
  const trackId = newTrackId(timeline, 'video');
  const withTrack = addTrack(timeline, 'video', name);
  const clip: EncoderClip = {
    id: nextClipId(withTrack),
    trackId,
    mediaId: SPECTRUM_MEDIA_ID,
    startMs,
    inMs: 0,
    durationMs: Math.max(MIN_CLIP_MS, endMs - startMs),
    volume: 0,
    opacity: 100,
    scale: SCALE_DEFAULT,
    x: 0,
    y: 0,
    fit: 'cover',
    motion: 'none',
    transition: 'cut',
    transitionMs: 500,
    text: '',
    spectrum: defaultSpectrum(audioTrackId),
  };
  return { timeline: stamped(withTrack, [...withTrack.clips, clip]), clipId: clip.id };
}

function startOf(clip: EncoderClip): number {
  return clip.startMs;
}

export function firstTrackFor(timeline: EncoderTimeline, media: EncoderMedia): EncoderTrack | null {
  const kind = trackKindOf(media.kind);
  const candidates = timeline.tracks.filter(isUnlockedOf.bind(null, kind));
  if (candidates.length === 0) {
    return null;
  }
  return media.kind === 'title' ? candidates[0] : candidates[candidates.length - 1];
}

function isUnlockedOf(kind: EncoderTrack['kind'], track: EncoderTrack): boolean {
  return track.kind === kind && !track.locked;
}

export function patchClip(
  timeline: EncoderTimeline,
  clipId: string,
  patch: Partial<EncoderClip>,
): EncoderTimeline {
  const clip = clipById(timeline, clipId);
  return clip ? replaceClip(timeline, { ...clip, ...patch, id: clip.id }) : timeline;
}

export function patchTrack(
  timeline: EncoderTimeline,
  trackId: string,
  patch: Partial<EncoderTrack>,
): EncoderTimeline {
  const tracks = timeline.tracks.map(swapTrack.bind(null, trackId, patch));
  return { ...timeline, tracks, updatedAt: new Date().toISOString() };
}

function swapTrack(
  trackId: string,
  patch: Partial<EncoderTrack>,
  track: EncoderTrack,
): EncoderTrack {
  return track.id === trackId ? { ...track, ...patch, id: track.id } : track;
}

function trackPrefix(kind: EncoderTrackKind): string {
  return kind === 'video' ? 'v' : 'a';
}

function newTrackId(timeline: EncoderTimeline, kind: EncoderTrackKind): string {
  return `${trackPrefix(kind)}${nextTrackNumber(timeline, kind)}`;
}

export function nextTrackNumber(timeline: EncoderTimeline, kind: EncoderTrackKind): number {
  const prefix = trackPrefix(kind);
  let max = 0;
  for (const track of timeline.tracks) {
    const found = track.id.startsWith(prefix) ? /^\d+$/.exec(track.id.slice(prefix.length)) : null;
    max = Math.max(max, found ? Number(found[0]) : 0);
  }
  return max + 1;
}

function isOfKind(kind: EncoderTrackKind, track: EncoderTrack): boolean {
  return track.kind === kind;
}

export function canAddTrack(timeline: EncoderTimeline, kind: EncoderTrackKind): boolean {
  return timeline.tracks.filter(isOfKind.bind(null, kind)).length < TRACKS_PER_KIND_MAX;
}

function insertionIndex(timeline: EncoderTimeline, kind: EncoderTrackKind): number {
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
  timeline: EncoderTimeline,
  kind: EncoderTrackKind,
  name: string,
): EncoderTimeline {
  if (!canAddTrack(timeline, kind)) {
    return timeline;
  }
  const track: EncoderTrack = {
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

export function trackClipCount(timeline: EncoderTimeline, trackId: string): number {
  return clipsOnTrack(timeline, trackId).length;
}

function isOnTrack(trackId: string, clip: EncoderClip): boolean {
  return clip.trackId === trackId;
}

export function removeTrack(timeline: EncoderTimeline, trackId: string): EncoderTimeline {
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

function isOtherTrack(trackId: string, track: EncoderTrack): boolean {
  return track.id !== trackId;
}

function isOtherClipTrack(trackId: string, clip: EncoderClip): boolean {
  return clip.trackId !== trackId;
}

export function moveTrack(
  timeline: EncoderTimeline,
  trackId: string,
  direction: -1 | 1,
): EncoderTimeline {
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
  timeline: EncoderTimeline,
  trackId: string,
  name: string,
): EncoderTimeline {
  const next = name.trim().slice(0, TRACK_NAME_MAX);
  const track = trackById(timeline, trackId);
  return track && next && next !== track.name
    ? patchTrack(timeline, trackId, { name: next })
    : timeline;
}

export function emptyTimeline(
  media: EncoderMedia[],
  videoName: string,
  audioName: string,
): EncoderTimeline {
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
  timeline: EncoderTimeline,
  patch: Partial<EncoderSequence>,
): EncoderTimeline {
  return {
    ...timeline,
    sequence: { ...timeline.sequence, ...patch },
    updatedAt: new Date().toISOString(),
  };
}

export function isLockedClip(timeline: EncoderTimeline, clip: EncoderClip): boolean {
  return trackById(timeline, clip.trackId)?.locked ?? true;
}
