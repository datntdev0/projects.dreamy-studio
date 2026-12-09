import { inject, Injectable, signal } from '@angular/core';
import { LayoutService } from '@layout/layout.service';
import { EncoderAssembleRequest, EncoderClip, EncoderMedia } from '@services/models/encoder.models';
import { EncoderExportSettings, EncoderRender } from '@services/models/encoder.models';
import { EncoderSequence, EncoderWaveform } from '@services/models/encoder.models';
import { EncoderTimeline, EncoderTrack, EncoderUnit } from '@services/models/encoder.models';
import { EncoderContextService } from '@services/postproduction-encoder-context.service';

import { canPlace, dragClip, firstTrackFor, insertMedia, isLockedClip } from './encoder.edit';
import { patchClip, patchSequence, patchTrack, removeClip, snapPoints } from './encoder.edit';
import { snapTo } from './encoder.edit';
import { splitClip } from './encoder.edit';
import { EncoderHistory, hasContentChange } from './encoder.history';
import { EncoderClipDrag, EncoderView } from './encoder.models';
import { EncoderPlayback } from './encoder.playback';
import { clampZoom, clipById, clipsAt, defaultView, frameMs, mediaById } from './encoder.rules';
import { pxToMs, SNAP_PX, timelineDuration, trackById, ZOOM_STEP } from './encoder.rules';
import { audioMediaIds, unpreparedAudioIds } from './encoder.rules';

const PLAY_TICK_MS = 40;

@Injectable({ providedIn: 'root' })
export class EncoderService {
  private readonly context = inject(EncoderContextService);
  private readonly layout = inject(LayoutService);
  private readonly history = inject(EncoderHistory);
  private readonly playback = inject(EncoderPlayback);
  private readonly views = signal<Record<number, EncoderView>>({});
  private readonly players = new Map<number, ReturnType<typeof setInterval>>();
  private readonly clocks = new Map<number, number>();
  private readonly gestures = new Map<number, EncoderTimeline>();

  readonly hardware = this.context.hardware;
  readonly loading = this.context.loading;
  readonly error = this.context.error;

  isLoaded(projectId: number): boolean {
    return this.context.isLoaded(projectId);
  }

  ensureLoaded(projectId: number): Promise<void> {
    return this.context.ensureLoaded(projectId);
  }

  loadHardware(): Promise<void> {
    return this.context.loadHardware();
  }

  unitsOf(projectId: number): EncoderUnit[] {
    return this.context.unitsOf(projectId);
  }

  catalogOf(projectId: number): EncoderMedia[] {
    return this.context.catalogOf(projectId);
  }

  async loadAssembleOptions(projectId: number): Promise<void> {
    await Promise.all([this.context.loadUnits(projectId), this.context.refreshMedia(projectId)]);
  }

  refreshMedia(projectId: number): Promise<void> {
    return this.context.refreshMedia(projectId);
  }

  importImages(projectId: number): Promise<EncoderMedia[]> {
    return this.context.importImages(projectId);
  }

  prepareWaveforms(projectId: number, timeline: EncoderTimeline | null): void {
    for (const mediaId of timeline ? unpreparedAudioIds(timeline) : []) {
      void this.context.prepare(projectId, mediaId);
    }
    for (const mediaId of timeline ? audioMediaIds(timeline) : []) {
      void this.context.loadWaveform(projectId, mediaId);
    }
  }

  waveformOf(projectId: number, mediaId: string): EncoderWaveform | null {
    return this.context.waveformOf(projectId, mediaId);
  }

  async assemble(projectId: number, request: EncoderAssembleRequest): Promise<void> {
    this.pause(projectId);
    if (await this.context.assemble(projectId, request)) {
      this.history.clear(projectId);
      this.patchView(projectId, {
        selectedClipId: null,
        playheadMs: 0,
        markInMs: null,
        markOutMs: null,
      });
    }
  }

  canUndo(projectId: number): boolean {
    return this.history.canUndo(projectId);
  }

  canRedo(projectId: number): boolean {
    return this.history.canRedo(projectId);
  }

  undo(projectId: number): void {
    const current = this.timelineOf(projectId);
    const target = current ? this.history.undo(projectId, current) : null;
    if (current && target) {
      this.restore(projectId, target, current);
    }
  }

  redo(projectId: number): void {
    const current = this.timelineOf(projectId);
    const target = current ? this.history.redo(projectId, current) : null;
    if (current && target) {
      this.restore(projectId, target, current);
    }
  }

  timelineOf(projectId: number): EncoderTimeline | null {
    return this.context.timelineOf(projectId);
  }

  rendersOf(projectId: number): EncoderRender[] {
    return this.context.rendersOf(projectId);
  }

  viewOf(projectId: number): EncoderView {
    return this.views()[projectId] ?? defaultView();
  }

  patchView(projectId: number, patch: Partial<EncoderView>): void {
    this.views.set({ ...this.views(), [projectId]: { ...this.viewOf(projectId), ...patch } });
  }

  selectedClip(projectId: number): EncoderClip | null {
    const timeline = this.timelineOf(projectId);
    return timeline ? clipById(timeline, this.viewOf(projectId).selectedClipId) : null;
  }

  select(projectId: number, clipId: string | null): void {
    this.patchView(projectId, { selectedClipId: clipId });
  }

  seek(projectId: number, ms: number): void {
    const timeline = this.timelineOf(projectId);
    const end = timeline ? timelineDuration(timeline) : 0;
    this.patchView(projectId, { playheadMs: Math.round(Math.max(0, Math.min(end, ms))) });
  }

  stepFrames(projectId: number, frames: number): void {
    const fps = this.timelineOf(projectId)?.sequence.fps ?? 24;
    this.pause(projectId);
    this.seek(projectId, this.viewOf(projectId).playheadMs + frames * frameMs(fps));
  }

  seekEdge(projectId: number, toEnd: boolean): void {
    const timeline = this.timelineOf(projectId);
    this.pause(projectId);
    this.seek(projectId, toEnd && timeline ? timelineDuration(timeline) : 0);
  }

  togglePlay(projectId: number): void {
    if (this.viewOf(projectId).playing) {
      this.pause(projectId);
    } else {
      this.play(projectId);
    }
  }

  play(projectId: number): void {
    const timeline = this.timelineOf(projectId);
    if (!timeline || this.players.has(projectId)) {
      return;
    }
    if (this.viewOf(projectId).playheadMs >= timelineDuration(timeline)) {
      this.seek(projectId, 0);
    }
    this.clocks.set(projectId, performance.now());
    this.players.set(projectId, setInterval(this.tick.bind(this, projectId), PLAY_TICK_MS));
    this.patchView(projectId, { playing: true });
    this.playback.syncAudio(projectId, timeline, this.viewOf(projectId).playheadMs, true);
  }

  pause(projectId: number): void {
    clearInterval(this.players.get(projectId));
    this.players.delete(projectId);
    this.playback.stop(projectId);
    if (this.viewOf(projectId).playing) {
      this.patchView(projectId, { playing: false });
    }
  }

  zoomBy(projectId: number, direction: 1 | -1): void {
    const current = this.viewOf(projectId).pxPerSec;
    this.setZoom(projectId, direction > 0 ? current * ZOOM_STEP : current / ZOOM_STEP);
  }

  setZoom(projectId: number, pxPerSec: number): void {
    this.patchView(projectId, { pxPerSec: clampZoom(pxPerSec) });
  }

  markIn(projectId: number): void {
    const view = this.viewOf(projectId);
    const out =
      view.markOutMs !== null && view.markOutMs <= view.playheadMs ? null : view.markOutMs;
    this.patchView(projectId, { markInMs: view.playheadMs, markOutMs: out });
  }

  markOut(projectId: number): void {
    const view = this.viewOf(projectId);
    const start = view.markInMs !== null && view.markInMs >= view.playheadMs ? null : view.markInMs;
    this.patchView(projectId, { markOutMs: view.playheadMs, markInMs: start });
  }

  clearMarks(projectId: number): void {
    this.patchView(projectId, { markInMs: null, markOutMs: null });
  }

  splitAtPlayhead(projectId: number): void {
    const timeline = this.timelineOf(projectId);
    if (!timeline) {
      return;
    }
    const ms = this.viewOf(projectId).playheadMs;
    const selected = this.selectedClip(projectId);
    const targets =
      selected && clipsAt(timeline, ms).includes(selected) ? [selected] : clipsAt(timeline, ms);
    let next = timeline;
    for (const clip of targets) {
      next = isLockedClip(next, clip) ? next : splitClip(next, clip.id, ms);
    }
    this.commit(projectId, next);
  }

  splitAt(projectId: number, clipId: string, ms: number): void {
    const timeline = this.timelineOf(projectId);
    const clip = timeline ? clipById(timeline, clipId) : null;
    if (timeline && clip && !isLockedClip(timeline, clip)) {
      this.commit(projectId, splitClip(timeline, clipId, ms));
    }
  }

  deleteSelected(projectId: number, ripple: boolean): void {
    const timeline = this.timelineOf(projectId);
    const clip = this.selectedClip(projectId);
    if (timeline && clip && !isLockedClip(timeline, clip)) {
      this.commit(projectId, removeClip(timeline, clip.id, ripple));
      this.select(projectId, null);
    }
  }

  beginDrag(
    projectId: number,
    clipId: string,
    edge: EncoderClipDrag['edge'],
  ): EncoderClipDrag | null {
    const timeline = this.timelineOf(projectId);
    const clip = timeline ? clipById(timeline, clipId) : null;
    if (!timeline || !clip || isLockedClip(timeline, clip)) {
      return null;
    }
    this.select(projectId, clipId);
    this.gestures.set(projectId, timeline);
    return { clipId, edge, origin: clip };
  }

  endDrag(projectId: number): void {
    const origin = this.gestures.get(projectId);
    const current = this.timelineOf(projectId);
    this.gestures.delete(projectId);
    if (origin && current && hasContentChange(origin, current)) {
      this.history.record(projectId, origin);
    }
  }

  applyDrag(projectId: number, drag: EncoderClipDrag, deltaMs: number): void {
    const timeline = this.timelineOf(projectId);
    if (!timeline) {
      return;
    }
    const view = this.viewOf(projectId);
    const threshold = view.snapping ? pxToMs(SNAP_PX, view.pxPerSec) : 0;
    const points = snapPoints(timeline, drag.clipId, view.playheadMs);
    const snap = snapToPoints.bind(null, points, threshold);
    this.commit(projectId, dragClip(timeline, drag, deltaMs, snap));
  }

  canDrop(projectId: number, mediaId: string, trackId: string): boolean {
    const timeline = this.timelineOf(projectId);
    const media = timeline ? mediaById(timeline, mediaId) : null;
    const track = timeline ? trackById(timeline, trackId) : null;
    return !!media && !!track && canPlace(track, media);
  }

  drop(projectId: number, mediaId: string, trackId: string, ms: number): void {
    const timeline = this.timelineOf(projectId);
    if (!timeline) {
      return;
    }
    const result = insertMedia(timeline, mediaId, trackId, ms);
    if (result.clipId) {
      this.commit(projectId, result.timeline);
      this.select(projectId, result.clipId);
    }
  }

  append(projectId: number, mediaId: string): void {
    const timeline = this.timelineOf(projectId);
    const media = timeline ? mediaById(timeline, mediaId) : null;
    const track = timeline && media ? firstTrackFor(timeline, media) : null;
    if (track) {
      this.drop(projectId, mediaId, track.id, this.viewOf(projectId).playheadMs);
    }
  }

  updateClip(projectId: number, clipId: string, patch: Partial<EncoderClip>): void {
    const timeline = this.timelineOf(projectId);
    if (timeline) {
      this.commit(projectId, patchClip(timeline, clipId, patch));
    }
  }

  updateTrack(projectId: number, trackId: string, patch: Partial<EncoderTrack>): void {
    const timeline = this.timelineOf(projectId);
    if (timeline) {
      this.commit(projectId, patchTrack(timeline, trackId, patch));
    }
  }

  updateSequence(projectId: number, patch: Partial<EncoderSequence>): void {
    const timeline = this.timelineOf(projectId);
    if (timeline) {
      this.commit(projectId, patchSequence(timeline, patch));
    }
  }

  async render(projectId: number, settings: EncoderExportSettings): Promise<void> {
    this.layout.showBottomTab('output');
    await this.context.render(projectId, settings);
  }

  cancelRender(projectId: number, renderId: number): Promise<void> {
    return this.context.cancel(projectId, renderId);
  }

  openRender(projectId: number, renderId: number, reveal: boolean): Promise<void> {
    return this.context.openRender(projectId, renderId, reveal);
  }

  showRenders(): void {
    this.layout.showBottomTab('output');
  }

  private commit(projectId: number, timeline: EncoderTimeline): void {
    const current = this.timelineOf(projectId);
    if (current && !this.gestures.has(projectId) && hasContentChange(current, timeline)) {
      this.history.record(projectId, current);
    }
    this.context.commit(projectId, timeline);
  }

  private restore(projectId: number, target: EncoderTimeline, current: EncoderTimeline): void {
    this.context.commit(projectId, { ...target, media: current.media });
    if (!clipById(target, this.viewOf(projectId).selectedClipId)) {
      this.select(projectId, null);
    }
  }

  private tick(projectId: number): void {
    const timeline = this.timelineOf(projectId);
    const now = performance.now();
    const elapsed = now - (this.clocks.get(projectId) ?? now);
    this.clocks.set(projectId, now);
    const end = timeline ? timelineDuration(timeline) : 0;
    const next = this.viewOf(projectId).playheadMs + elapsed;
    if (next >= end) {
      this.seek(projectId, end);
      this.pause(projectId);
      return;
    }
    const playheadMs = Math.round(next);
    this.patchView(projectId, { playheadMs });
    if (timeline) {
      this.playback.syncAudio(projectId, timeline, playheadMs, true);
    }
  }
}

function snapToPoints(points: number[], threshold: number, ms: number): number {
  return threshold > 0 ? snapTo(ms, points, threshold) : ms;
}
