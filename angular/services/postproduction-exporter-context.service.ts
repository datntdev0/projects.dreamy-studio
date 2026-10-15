import { inject, Injectable, signal } from '@angular/core';
import { decodeBytes } from '@shared/utils/spectrum';

import { LibraryStoreService } from './library-store.service';
import { ExporterAssembleRequest, ExportSettings } from './models/exporter.models';
import { ExporterHardware, ExporterMedia, ExporterRender } from './models/exporter.models';
import { ExporterSpectrum, ExporterSpectrumPayload } from './models/exporter.models';
import { ExporterTimeline, ExporterUnit, ExporterWaveform } from './models/exporter.models';
import { PipelineEvent, PipelineSnapshot, trackPipeline } from './models/pipeline.models';
import { ProjectError, toProjectError } from './models/project.models';
import { PipelineContextService } from './pipeline-context.service';
import { ExporterStoreService } from './postproduction-exporter-store.service';
import { watchWorkspacePath, WorkspaceContextService } from './workspace-context.service';

const SAVE_DELAY_MS = 400;
const POLL_MS = 500;
const EMPTY_SPECTRUM: ExporterSpectrum = { rate: 1, bands: 1, levels: new Uint8Array() };

function isActive(render: ExporterRender): boolean {
  return render.status === 'queued' || render.status === 'running';
}

function carryPrepared(prior: Map<string, ExporterMedia>, media: ExporterMedia): ExporterMedia {
  const before = prior.get(media.id);
  if (!before || before.durationMs !== media.durationMs) {
    return media;
  }
  return { ...media, url: media.url ?? before.url, peaks: media.peaks ?? before.peaks };
}

function indexById(items: ExporterMedia[]): Map<string, ExporterMedia> {
  return new Map(items.map(entryOf));
}

function entryOf(media: ExporterMedia): [string, ExporterMedia] {
  return [media.id, media];
}

function mergeCatalog(current: ExporterMedia[], incoming: ExporterMedia[]): ExporterMedia[] {
  const prior = indexById(current);
  return incoming.map(carryPrepared.bind(null, prior));
}

function staleIds(current: ExporterMedia[], incoming: ExporterMedia[]): string[] {
  const prior = indexById(current);
  const stale: string[] = [];
  for (const media of incoming) {
    const before = prior.get(media.id);
    if (before && before.durationMs !== media.durationMs) {
      stale.push(media.id);
    }
  }
  return stale;
}

function idOf(media: ExporterMedia): string {
  return media.id;
}

function mergeImported(current: ExporterMedia[], imported: ExporterMedia[]): ExporterMedia[] {
  const incoming = new Set(imported.map(idOf));
  const kept: ExporterMedia[] = [];
  for (const media of current) {
    if (!incoming.has(media.id)) {
      kept.push(media);
    }
  }
  return [...kept, ...imported];
}

function replaceMedia(items: ExporterMedia[], next: ExporterMedia): ExporterMedia[] {
  return items.map(swapMedia.bind(null, next));
}

function swapMedia(next: ExporterMedia, media: ExporterMedia): ExporterMedia {
  return media.id === next.id ? next : media;
}

function decodeSpectrum(payload: ExporterSpectrumPayload): ExporterSpectrum {
  return { ...payload, levels: decodeBytes(payload.levels) };
}

function mediaKey(projectId: number, mediaId: string): string {
  return `${projectId}:${mediaId}`;
}

function withoutKey<T>(entries: Record<string, T>, key: string): Record<string, T> {
  const rest = { ...entries };
  delete rest[key];
  return rest;
}

function withoutMedia(timeline: ExporterTimeline): ExporterTimeline {
  return { ...timeline, media: [] };
}

@Injectable({ providedIn: 'root' })
export class ExporterContextService {
  private readonly store = inject(ExporterStoreService);
  private readonly library = inject(LibraryStoreService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly timelines = signal<Record<number, ExporterTimeline | null>>({});
  private readonly renders = signal<Record<number, ExporterRender[]>>({});
  private readonly pipelines = signal<PipelineSnapshot[]>([]);
  private readonly units = signal<Record<number, ExporterUnit[]>>({});
  private readonly catalogs = signal<Record<number, ExporterMedia[]>>({});
  private readonly waveforms = signal<Record<string, ExporterWaveform>>({});
  private readonly spectra = signal<Record<string, ExporterSpectrum>>({});
  private readonly loadedIds = signal<Record<number, true>>({});
  private readonly hardwareList = signal<ExporterHardware[]>([]);
  private readonly busy = signal(false);
  private readonly failure = signal<ProjectError | null>(null);
  private readonly saveTimers = new Map<number, ReturnType<typeof setTimeout>>();
  private readonly pollTimers = new Map<number, ReturnType<typeof setTimeout>>();
  private readonly preparing = new Map<string, Promise<void>>();
  private readonly waveformLoads = new Map<string, Promise<void>>();
  private readonly spectrumLoads = new Map<string, Promise<void>>();
  private hardwareLoad: Promise<void> | null = null;
  private fetchQueue: Promise<void> = Promise.resolve();

  readonly hardware = this.hardwareList.asReadonly();
  readonly loading = this.busy.asReadonly();
  readonly error = this.failure.asReadonly();

  constructor() {
    inject(PipelineContextService).register(this.pipelines.asReadonly());
    watchWorkspacePath(this.workspace.current, this.reset.bind(this));
  }

  isLoaded(projectId: number): boolean {
    return this.loadedIds()[projectId] === true;
  }

  timelineOf(projectId: number): ExporterTimeline | null {
    return this.timelines()[projectId] ?? null;
  }

  rendersOf(projectId: number): ExporterRender[] {
    return this.renders()[projectId] ?? [];
  }

  isRendering(projectId: number): boolean {
    return this.rendersOf(projectId).some(isActive);
  }

  unitsOf(projectId: number): ExporterUnit[] {
    return this.units()[projectId] ?? [];
  }

  catalogOf(projectId: number): ExporterMedia[] {
    return this.catalogs()[projectId] ?? [];
  }

  waveformOf(projectId: number, mediaId: string): ExporterWaveform | null {
    return this.waveforms()[mediaKey(projectId, mediaId)] ?? null;
  }

  spectrumOf(projectId: number, mediaId: string): ExporterSpectrum | null {
    return this.spectra()[mediaKey(projectId, mediaId)] ?? null;
  }

  async ensureLoaded(projectId: number): Promise<void> {
    if (!this.isLoaded(projectId)) {
      await this.load(projectId);
    }
  }

  commit(projectId: number, timeline: ExporterTimeline): void {
    this.storeTimeline(projectId, timeline);
    clearTimeout(this.saveTimers.get(projectId));
    this.saveTimers.set(projectId, setTimeout(this.persist.bind(this, projectId), SAVE_DELAY_MS));
  }

  async create(projectId: number, timeline: ExporterTimeline): Promise<void> {
    this.storeTimeline(projectId, timeline);
    clearTimeout(this.saveTimers.get(projectId));
    await this.persist(projectId);
  }

  loadHardware(): Promise<void> {
    this.hardwareLoad ??= this.fetchHardware();
    return this.hardwareLoad;
  }

  async loadUnits(projectId: number): Promise<void> {
    try {
      this.units.set({ ...this.units(), [projectId]: await this.store.units(projectId) });
    } catch (cause) {
      this.failure.set(toProjectError(cause));
    }
  }

  async assemble(projectId: number, request: ExporterAssembleRequest): Promise<boolean> {
    this.busy.set(true);
    try {
      this.storeTimeline(projectId, await this.store.timelineAssemble(projectId, request));
      this.forgetPrepared(projectId);
      return true;
    } catch (cause) {
      this.failure.set(toProjectError(cause));
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  async refreshMedia(projectId: number): Promise<void> {
    try {
      const catalog = await this.store.mediaList(projectId);
      this.catalogs.set({ ...this.catalogs(), [projectId]: catalog });
      this.mergeIntoTimeline(projectId, catalog);
    } catch (cause) {
      this.failure.set(toProjectError(cause));
    }
  }

  async importImages(projectId: number): Promise<ExporterMedia[]> {
    try {
      const paths = await this.library.pick('image');
      if (paths.length === 0) {
        return [];
      }
      const imported = await this.store.mediaImport(projectId, paths);
      this.addImported(projectId, imported);
      return imported;
    } catch (cause) {
      this.failure.set(toProjectError(cause));
      return [];
    }
  }

  prepare(projectId: number, mediaId: string): Promise<void> {
    const key = `${projectId}:${mediaId}`;
    const pending = this.preparing.get(key) ?? this.enqueuePrepare(projectId, mediaId);
    this.preparing.set(key, pending);
    return pending;
  }

  loadSpectrum(projectId: number, mediaId: string): Promise<void> {
    const key = mediaKey(projectId, mediaId);
    const pending =
      this.spectrumLoads.get(key) ?? this.enqueue(this.runSpectrum.bind(this, projectId, mediaId));
    this.spectrumLoads.set(key, pending);
    return pending;
  }

  loadWaveform(projectId: number, mediaId: string): Promise<void> {
    const key = mediaKey(projectId, mediaId);
    const pending =
      this.waveformLoads.get(key) ?? this.enqueue(this.runWaveform.bind(this, projectId, mediaId));
    this.waveformLoads.set(key, pending);
    return pending;
  }

  async openRender(projectId: number, renderId: number, reveal: boolean): Promise<void> {
    try {
      await this.store.renderOpen(projectId, renderId, reveal);
    } catch (cause) {
      this.failure.set(toProjectError(cause));
    }
  }

  async render(projectId: number, settings: ExportSettings): Promise<void> {
    try {
      const render = await this.store.renderStart(
        projectId,
        settings,
        this.handlePipelineEvent.bind(this, projectId),
      );
      this.storeRenders(projectId, [render, ...this.rendersOf(projectId)]);
      this.schedulePoll(projectId);
    } catch (cause) {
      this.failure.set(toProjectError(cause));
    }
  }

  async cancel(projectId: number, renderId: number): Promise<void> {
    await this.store.renderCancel(projectId, renderId);
    await this.refreshRenders(projectId);
  }

  async cleanup(projectId: number): Promise<void> {
    await this.store.outputCleanup(projectId);
    if (this.isLoaded(projectId)) {
      await this.refreshRenders(projectId);
    }
  }

  reset(): void {
    this.saveTimers.forEach(clearTimeout);
    this.pollTimers.forEach(clearTimeout);
    this.saveTimers.clear();
    this.pollTimers.clear();
    this.preparing.clear();
    this.waveformLoads.clear();
    this.spectrumLoads.clear();
    this.fetchQueue = Promise.resolve();
    this.timelines.set({});
    this.units.set({});
    this.catalogs.set({});
    this.waveforms.set({});
    this.spectra.set({});
    this.renders.set({});
    this.pipelines.set([]);
    this.loadedIds.set({});
    this.busy.set(false);
    this.failure.set(null);
  }

  private async load(projectId: number): Promise<void> {
    this.busy.set(true);
    this.failure.set(null);
    try {
      const [timeline, renders] = await Promise.all([
        this.store.timelineGet(projectId),
        this.store.renderList(projectId),
      ]);
      this.storeTimeline(projectId, timeline);
      this.storeRenders(projectId, renders);
      this.loadedIds.set({ ...this.loadedIds(), [projectId]: true });
      this.schedulePoll(projectId);
    } catch (cause) {
      this.failure.set(toProjectError(cause));
    } finally {
      this.busy.set(false);
    }
  }

  private async fetchHardware(): Promise<void> {
    try {
      this.hardwareList.set(await this.store.hardware());
    } catch (cause) {
      this.hardwareLoad = null;
      this.failure.set(toProjectError(cause));
    }
  }

  private async persist(projectId: number): Promise<void> {
    this.saveTimers.delete(projectId);
    const timeline = this.timelineOf(projectId);
    if (!timeline) {
      return;
    }
    try {
      await this.store.timelineSave(projectId, withoutMedia(timeline));
    } catch (cause) {
      this.failure.set(toProjectError(cause));
    }
  }

  private enqueuePrepare(projectId: number, mediaId: string): Promise<void> {
    return this.enqueue(this.runPrepare.bind(this, projectId, mediaId));
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    const run = this.fetchQueue.then(task);
    this.fetchQueue = run;
    return run;
  }

  private async runSpectrum(projectId: number, mediaId: string): Promise<void> {
    const key = mediaKey(projectId, mediaId);
    try {
      const spectrum = decodeSpectrum(await this.store.spectrum(projectId, mediaId));
      this.spectra.set({ ...this.spectra(), [key]: spectrum });
    } catch (cause) {
      this.spectra.set({ ...this.spectra(), [key]: EMPTY_SPECTRUM });
      this.failure.set(toProjectError(cause));
    }
  }

  private async runWaveform(projectId: number, mediaId: string): Promise<void> {
    const key = mediaKey(projectId, mediaId);
    try {
      this.waveforms.set({
        ...this.waveforms(),
        [key]: await this.store.waveform(projectId, mediaId),
      });
    } catch (cause) {
      this.waveforms.set({ ...this.waveforms(), [key]: { rate: 1, peaks: [] } });
      this.failure.set(toProjectError(cause));
    }
  }

  private async runPrepare(projectId: number, mediaId: string): Promise<void> {
    try {
      this.patchMedia(projectId, await this.store.mediaPrepare(projectId, mediaId));
    } catch (cause) {
      this.failure.set(toProjectError(cause));
    }
  }

  private patchMedia(projectId: number, media: ExporterMedia): void {
    const timeline = this.timelineOf(projectId);
    if (timeline) {
      this.storeTimeline(projectId, { ...timeline, media: replaceMedia(timeline.media, media) });
    }
  }

  private addImported(projectId: number, imported: ExporterMedia[]): void {
    const catalog = mergeImported(this.catalogOf(projectId), imported);
    this.catalogs.set({ ...this.catalogs(), [projectId]: catalog });
    const timeline = this.timelineOf(projectId);
    if (timeline) {
      const media = mergeImported(timeline.media, imported);
      this.storeTimeline(projectId, { ...timeline, media });
    }
  }

  private mergeIntoTimeline(projectId: number, catalog: ExporterMedia[]): void {
    const timeline = this.timelineOf(projectId);
    if (!timeline) {
      return;
    }
    for (const id of staleIds(timeline.media, catalog)) {
      this.preparing.delete(`${projectId}:${id}`);
      this.forgetAnalysis(projectId, id);
    }
    this.storeTimeline(projectId, { ...timeline, media: mergeCatalog(timeline.media, catalog) });
  }

  private forgetAnalysis(projectId: number, mediaId: string): void {
    const key = mediaKey(projectId, mediaId);
    this.waveformLoads.delete(key);
    this.waveforms.set(withoutKey(this.waveforms(), key));
    this.spectrumLoads.delete(key);
    this.spectra.set(withoutKey(this.spectra(), key));
  }

  private forgetPrepared(projectId: number): void {
    for (const key of [...this.preparing.keys()]) {
      if (key.startsWith(`${projectId}:`)) {
        this.preparing.delete(key);
      }
    }
  }

  private schedulePoll(projectId: number): void {
    if (this.pollTimers.has(projectId) || !this.isRendering(projectId)) {
      return;
    }
    this.pollTimers.set(projectId, setTimeout(this.poll.bind(this, projectId), POLL_MS));
  }

  private async poll(projectId: number): Promise<void> {
    this.pollTimers.delete(projectId);
    await this.refreshRenders(projectId);
    this.schedulePoll(projectId);
  }

  private handlePipelineEvent(projectId: number, event: PipelineEvent): void {
    this.pipelines.set(trackPipeline(this.pipelines(), event));
    if (event.type === 'finished') {
      void this.refreshRenders(projectId);
    }
  }

  private async refreshRenders(projectId: number): Promise<void> {
    try {
      this.storeRenders(projectId, await this.store.renderList(projectId));
    } catch (cause) {
      this.failure.set(toProjectError(cause));
    }
  }

  private storeTimeline(projectId: number, timeline: ExporterTimeline | null): void {
    this.timelines.set({ ...this.timelines(), [projectId]: timeline });
  }

  private storeRenders(projectId: number, renders: ExporterRender[]): void {
    this.renders.set({ ...this.renders(), [projectId]: renders });
  }
}
