import { inject, Injectable, signal } from '@angular/core';
import {
  ExporterAssembleRequest,
  ExporterClip,
  ExporterMedia,
} from '@services/models/exporter.models';
import { ExporterRender, ExportSettings } from '@services/models/exporter.models';
import { ExporterSequence } from '@services/models/exporter.models';
import { ExporterSpectrum, ExporterWaveform } from '@services/models/exporter.models';
import {
  ExporterTimeline,
  ExporterTrack,
  ExporterTrackKind,
} from '@services/models/exporter.models';
import { ExporterEpisode, ExporterEpisodeBook } from '@services/models/exporter.models';
import { ExporterEpisodePlan, ExporterEpisodeSummary } from '@services/models/exporter.models';
import { ExporterUnit } from '@services/models/exporter.models';
import { ExporterContextService } from '@services/postproduction-exporter-context.service';
import { ExporterEpisodeAssembly } from '@services/postproduction-exporter-context.service';
import { LanguageService } from '@shared/language/language.service';

import { ExporterConfirmService } from './exporter.confirm.service';
import { addLinkedAudio, addTrack, dragClip, dropSlot, emptyTimeline } from './exporter.edit';
import { firstTrackFor } from './exporter.edit';
import { insertMedia, isLockedClip, moveTrack, nextTrackNumber, patchClip } from './exporter.edit';
import { patchSequence, patchTrack, removeClip, removeTrack, renameTrack } from './exporter.edit';
import { setClipSpeed, snapPoints, snapTo, splitClip, trackClipCount } from './exporter.edit';
import { assemblySegments, episodeUnits } from './exporter.episodes.rules';
import { ExporterHistory, hasContentChange } from './exporter.history';
import {
  ExporterClipDrag,
  ExporterDropSlot,
  ExporterMediaDrag,
  ExporterView,
} from './exporter.models';
import { ExporterSpectrumRequest } from './exporter.models';
import { ExporterPlayback } from './exporter.playback';
import { clampZoom, clipById, clipsAt, defaultView, frameMs, mediaById } from './exporter.rules';
import { pxToMs, SNAP_PX, timelineDuration, trackById, ZOOM_STEP } from './exporter.rules';
import { audioMediaIds, unpreparedAudioIds } from './exporter.rules';
import { BIN_WIDTH_LIMITS, TIMELINE_HEIGHT_LIMITS } from './exporter.rules';
import { insertSpectrum, spectrumMediaIds } from './exporter.spectrum';

const PLAY_TICK_MS = 40;

@Injectable({ providedIn: 'root' })
export class ExporterService {
  private readonly context = inject(ExporterContextService);
  private readonly history = inject(ExporterHistory);
  private readonly playback = inject(ExporterPlayback);
  private readonly confirm = inject(ExporterConfirmService);
  private readonly language = inject(LanguageService);
  private readonly views = signal<Record<number, ExporterView>>({});
  private readonly players = new Map<number, ReturnType<typeof setInterval>>();
  private readonly clocks = new Map<number, number>();
  private readonly gestures = new Map<number, ExporterTimeline>();

  readonly mediaDrag = signal<ExporterMediaDrag | null>(null);
  readonly binWidth = signal(BIN_WIDTH_LIMITS.initial);
  readonly timelineHeight = signal(TIMELINE_HEIGHT_LIMITS.initial);
  readonly binLimits = BIN_WIDTH_LIMITS;
  readonly timelineLimits = TIMELINE_HEIGHT_LIMITS;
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

  unitsOf(projectId: number): ExporterUnit[] {
    return this.context.unitsOf(projectId);
  }

  catalogOf(projectId: number): ExporterMedia[] {
    return this.context.catalogOf(projectId);
  }

  loadUnits(projectId: number): Promise<void> {
    return this.context.loadUnits(projectId);
  }

  async loadAssembleOptions(projectId: number): Promise<void> {
    await Promise.all([this.context.loadUnits(projectId), this.context.refreshMedia(projectId)]);
  }

  refreshMedia(projectId: number): Promise<void> {
    return this.context.refreshMedia(projectId);
  }

  importImages(projectId: number): Promise<ExporterMedia[]> {
    return this.context.importImages(projectId);
  }

  prepareWaveforms(projectId: number, timeline: ExporterTimeline | null): void {
    for (const mediaId of timeline ? unpreparedAudioIds(timeline) : []) {
      void this.context.prepare(projectId, mediaId);
    }
    for (const mediaId of timeline ? audioMediaIds(timeline) : []) {
      void this.context.loadWaveform(projectId, mediaId);
    }
  }

  prepareSpectra(projectId: number, timeline: ExporterTimeline | null): void {
    for (const mediaId of timeline ? spectrumMediaIds(timeline) : []) {
      void this.context.loadSpectrum(projectId, mediaId);
    }
  }

  spectrumOf(projectId: number, mediaId: string): ExporterSpectrum | null {
    return this.context.spectrumOf(projectId, mediaId);
  }

  waveformOf(projectId: number, mediaId: string): ExporterWaveform | null {
    return this.context.waveformOf(projectId, mediaId);
  }

  beginEdit(projectId: number): void {
    const timeline = this.timelineOf(projectId);
    if (timeline && !this.gestures.has(projectId)) {
      this.gestures.set(projectId, timeline);
    }
  }

  async assemble(projectId: number, request: ExporterAssembleRequest): Promise<void> {
    this.pause(projectId);
    if (await this.context.assemble(projectId, request)) {
      this.resetEditor(projectId);
    }
  }

  episodeBookOf(projectId: number): ExporterEpisodeBook | null {
    return this.context.episodeBookOf(projectId);
  }

  activeEpisodeOf(projectId: number): ExporterEpisodeSummary | null {
    return this.context.activeEpisodeOf(projectId);
  }

  async selectEpisode(projectId: number, episodeId: string): Promise<void> {
    this.pause(projectId);
    if (await this.context.selectEpisode(projectId, episodeId)) {
      this.resetEditor(projectId);
    }
  }

  async saveEpisodes(
    projectId: number,
    plan: ExporterEpisodePlan,
    episodes: ExporterEpisode[],
  ): Promise<boolean> {
    this.pause(projectId);
    const before = this.context.activeEpisodeIdOf(projectId);
    const saved = await this.context.saveEpisodes(projectId, plan, episodes);
    if (saved && before !== this.context.activeEpisodeIdOf(projectId)) {
      this.resetEditor(projectId);
    }
    return saved;
  }

  async assembleMissing(projectId: number): Promise<number> {
    this.pause(projectId);
    await this.loadAssembleOptions(projectId);
    const units = this.context.unitsOf(projectId);
    const catalog = this.context.catalogOf(projectId);
    const jobs: ExporterEpisodeAssembly[] = [];
    for (const episode of this.context.episodeBookOf(projectId)?.episodes ?? []) {
      const segments = assemblySegments(episodeUnits(units, episode), catalog);
      if (!episode.assembled && segments.length > 0) {
        jobs.push({ episodeId: episode.id, request: { segments } });
      }
    }
    const done = await this.context.assembleEpisodes(projectId, jobs);
    if (done > 0) {
      this.resetEditor(projectId);
    }
    return done;
  }

  async createEmpty(projectId: number): Promise<void> {
    const videoName = this.language.translate('exporter.track.defaultVideo', { n: 1 });
    const audioName = this.language.translate('exporter.track.defaultAudio', { n: 1 });
    const media = this.context.catalogOf(projectId);
    await this.context.create(projectId, emptyTimeline(media, videoName, audioName));
    this.history.clear(projectId);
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

  timelineOf(projectId: number): ExporterTimeline | null {
    return this.context.timelineOf(projectId);
  }

  rendersOf(projectId: number): ExporterRender[] {
    return this.context.rendersOf(projectId);
  }

  viewOf(projectId: number): ExporterView {
    return this.views()[projectId] ?? defaultView();
  }

  patchView(projectId: number, patch: Partial<ExporterView>): void {
    this.views.set({ ...this.views(), [projectId]: { ...this.viewOf(projectId), ...patch } });
  }

  selectedClip(projectId: number): ExporterClip | null {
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
    edge: ExporterClipDrag['edge'],
  ): ExporterClipDrag | null {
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

  applyDrag(
    projectId: number,
    drag: ExporterClipDrag,
    deltaMs: number,
    targetTrackId: string | null,
  ): void {
    const timeline = this.timelineOf(projectId);
    if (!timeline) {
      return;
    }
    const view = this.viewOf(projectId);
    const threshold = view.snapping ? pxToMs(SNAP_PX, view.pxPerSec) : 0;
    const points = snapPoints(timeline, drag.clipId, view.playheadMs);
    const snap = snapToPoints.bind(null, points, threshold);
    this.commit(projectId, dragClip(timeline, drag, deltaMs, snap, targetTrackId));
  }

  drop(projectId: number, mediaId: string, trackId: string, ms: number): void {
    const timeline = this.timelineOf(projectId);
    if (!timeline) {
      return;
    }
    const result = insertMedia(timeline, mediaId, trackId, ms);
    if (result.clipId) {
      const name = this.language.translate('exporter.track.defaultAudio', {
        n: nextTrackNumber(result.timeline, 'audio'),
      });
      this.commit(projectId, addLinkedAudio(result.timeline, result.clipId, name));
      this.select(projectId, result.clipId);
    }
  }

  dropSlotOf(
    projectId: number,
    mediaId: string,
    trackId: string,
    ms: number,
  ): ExporterDropSlot | null {
    const timeline = this.timelineOf(projectId);
    return timeline ? dropSlot(timeline, mediaId, trackId, ms) : null;
  }

  moveMediaDrag(drag: Omit<ExporterMediaDrag, 'slot'>, ms: number): void {
    const slot = drag.trackId
      ? this.dropSlotOf(drag.projectId, drag.media.id, drag.trackId, ms)
      : null;
    this.mediaDrag.set({ ...drag, slot });
  }

  endMediaDrag(): void {
    const drag = this.mediaDrag();
    this.mediaDrag.set(null);
    if (drag?.trackId && drag.slot) {
      this.drop(drag.projectId, drag.media.id, drag.trackId, drag.slot.startMs);
    }
  }

  cancelMediaDrag(): void {
    this.mediaDrag.set(null);
  }

  append(projectId: number, mediaId: string): void {
    const timeline = this.timelineOf(projectId);
    const media = timeline ? mediaById(timeline, mediaId) : null;
    const track = timeline && media ? firstTrackFor(timeline, media) : null;
    if (track) {
      this.drop(projectId, mediaId, track.id, this.viewOf(projectId).playheadMs);
    }
  }

  addSpectrum(projectId: number, request: ExporterSpectrumRequest): void {
    const timeline = this.timelineOf(projectId);
    if (!timeline) {
      return;
    }
    const name = this.language.translate('exporter.track.spectrum');
    const result = insertSpectrum(timeline, request, name);
    const clip = clipById(result.timeline, result.clipId);
    if (clip) {
      this.commit(projectId, result.timeline);
      this.select(projectId, clip.id);
      this.seek(projectId, Math.max(clip.startMs, this.viewOf(projectId).playheadMs));
    }
  }

  updateClip(projectId: number, clipId: string, patch: Partial<ExporterClip>): void {
    const timeline = this.timelineOf(projectId);
    if (timeline) {
      this.commit(projectId, patchClip(timeline, clipId, patch));
    }
  }

  setSpeed(projectId: number, clipId: string, speed: number): void {
    const timeline = this.timelineOf(projectId);
    if (timeline) {
      this.commit(projectId, setClipSpeed(timeline, clipId, speed));
    }
  }

  updateTrack(projectId: number, trackId: string, patch: Partial<ExporterTrack>): void {
    const timeline = this.timelineOf(projectId);
    if (timeline) {
      this.commit(projectId, patchTrack(timeline, trackId, patch));
    }
  }

  addTrack(projectId: number, kind: ExporterTrackKind): void {
    const timeline = this.timelineOf(projectId);
    if (timeline) {
      const key = kind === 'video' ? 'exporter.track.defaultVideo' : 'exporter.track.defaultAudio';
      const name = this.language.translate(key, { n: nextTrackNumber(timeline, kind) });
      this.commit(projectId, addTrack(timeline, kind, name));
    }
  }

  async removeTrack(projectId: number, trackId: string): Promise<void> {
    const timeline = this.timelineOf(projectId);
    const track = timeline ? trackById(timeline, trackId) : null;
    if (!timeline || !track) {
      return;
    }
    const count = trackClipCount(timeline, trackId);
    if (count > 0 && !(await this.confirm.deleteTrack(track, count))) {
      return;
    }
    const current = this.timelineOf(projectId);
    if (current) {
      this.commit(projectId, removeTrack(current, trackId));
      this.dropSelectionIfGone(projectId);
    }
  }

  moveTrack(projectId: number, trackId: string, direction: -1 | 1): void {
    const timeline = this.timelineOf(projectId);
    if (timeline) {
      this.commit(projectId, moveTrack(timeline, trackId, direction));
    }
  }

  renameTrack(projectId: number, trackId: string, name: string): void {
    const timeline = this.timelineOf(projectId);
    if (timeline) {
      this.commit(projectId, renameTrack(timeline, trackId, name));
    }
  }

  updateSequence(projectId: number, patch: Partial<ExporterSequence>): void {
    const timeline = this.timelineOf(projectId);
    if (timeline) {
      this.commit(projectId, patchSequence(timeline, patch));
    }
  }

  render(projectId: number, settings: ExportSettings): Promise<void> {
    return this.context.render(projectId, settings);
  }

  renderMany(projectId: number, list: ExportSettings[]): Promise<void> {
    return this.context.renderMany(projectId, list);
  }

  cancelRender(projectId: number, renderId: number): Promise<void> {
    return this.context.cancel(projectId, renderId);
  }

  openRender(projectId: number, renderId: number, reveal: boolean): Promise<void> {
    return this.context.openRender(projectId, renderId, reveal);
  }

  private resetEditor(projectId: number): void {
    this.history.clear(projectId);
    this.patchView(projectId, {
      selectedClipId: null,
      playheadMs: 0,
      markInMs: null,
      markOutMs: null,
    });
  }

  private commit(projectId: number, timeline: ExporterTimeline): void {
    const current = this.timelineOf(projectId);
    if (current && !this.gestures.has(projectId) && hasContentChange(current, timeline)) {
      this.history.record(projectId, current);
    }
    this.context.commit(projectId, timeline);
  }

  private restore(projectId: number, target: ExporterTimeline, current: ExporterTimeline): void {
    this.context.commit(projectId, { ...target, media: current.media });
    this.dropSelectionIfGone(projectId);
  }

  private dropSelectionIfGone(projectId: number): void {
    const timeline = this.timelineOf(projectId);
    if (timeline && !clipById(timeline, this.viewOf(projectId).selectedClipId)) {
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
