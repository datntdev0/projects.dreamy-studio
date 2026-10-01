import { inject, Injectable, signal } from '@angular/core';

import { EncoderExportSettings, EncoderRender, EncoderTimeline } from './models/encoder.models';
import { ProjectError, toProjectError } from './models/project.models';
import { EncoderStoreService } from './postproduction-encoder-store.service';
import { watchWorkspacePath, WorkspaceContextService } from './workspace-context.service';

const SAVE_DELAY_MS = 400;
const POLL_MS = 500;

function isActive(render: EncoderRender): boolean {
  return render.status === 'queued' || render.status === 'running';
}

@Injectable({ providedIn: 'root' })
export class EncoderContextService {
  private readonly store = inject(EncoderStoreService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly timelines = signal<Record<number, EncoderTimeline | null>>({});
  private readonly renders = signal<Record<number, EncoderRender[]>>({});
  private readonly loadedIds = signal<Record<number, true>>({});
  private readonly busy = signal(false);
  private readonly failure = signal<ProjectError | null>(null);
  private readonly saveTimers = new Map<number, ReturnType<typeof setTimeout>>();
  private readonly pollTimers = new Map<number, ReturnType<typeof setTimeout>>();

  readonly loading = this.busy.asReadonly();
  readonly error = this.failure.asReadonly();

  constructor() {
    watchWorkspacePath(this.workspace.current, this.reset.bind(this));
  }

  isLoaded(projectId: number): boolean {
    return this.loadedIds()[projectId] === true;
  }

  timelineOf(projectId: number): EncoderTimeline | null {
    return this.timelines()[projectId] ?? null;
  }

  rendersOf(projectId: number): EncoderRender[] {
    return this.renders()[projectId] ?? [];
  }

  async ensureLoaded(projectId: number): Promise<void> {
    if (!this.isLoaded(projectId)) {
      await this.load(projectId);
    }
  }

  commit(projectId: number, timeline: EncoderTimeline): void {
    this.storeTimeline(projectId, timeline);
    clearTimeout(this.saveTimers.get(projectId));
    this.saveTimers.set(projectId, setTimeout(this.persist.bind(this, projectId), SAVE_DELAY_MS));
  }

  async assemble(projectId: number): Promise<void> {
    this.busy.set(true);
    try {
      this.storeTimeline(projectId, await this.store.timelineAssemble(projectId));
    } catch (cause) {
      this.failure.set(toProjectError(cause));
    } finally {
      this.busy.set(false);
    }
  }

  async render(projectId: number, settings: EncoderExportSettings): Promise<void> {
    try {
      const render = await this.store.renderStart(projectId, settings);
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

  reset(): void {
    this.saveTimers.forEach(clearTimeout);
    this.pollTimers.forEach(clearTimeout);
    this.saveTimers.clear();
    this.pollTimers.clear();
    this.timelines.set({});
    this.renders.set({});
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

  private async persist(projectId: number): Promise<void> {
    this.saveTimers.delete(projectId);
    const timeline = this.timelineOf(projectId);
    if (!timeline) {
      return;
    }
    try {
      await this.store.timelineSave(projectId, timeline);
    } catch (cause) {
      this.failure.set(toProjectError(cause));
    }
  }

  private schedulePoll(projectId: number): void {
    if (this.pollTimers.has(projectId) || !this.rendersOf(projectId).some(isActive)) {
      return;
    }
    this.pollTimers.set(projectId, setTimeout(this.poll.bind(this, projectId), POLL_MS));
  }

  private async poll(projectId: number): Promise<void> {
    this.pollTimers.delete(projectId);
    await this.refreshRenders(projectId);
    this.schedulePoll(projectId);
  }

  private async refreshRenders(projectId: number): Promise<void> {
    try {
      this.storeRenders(projectId, await this.store.renderList(projectId));
    } catch (cause) {
      this.failure.set(toProjectError(cause));
    }
  }

  private storeTimeline(projectId: number, timeline: EncoderTimeline | null): void {
    this.timelines.set({ ...this.timelines(), [projectId]: timeline });
  }

  private storeRenders(projectId: number, renders: EncoderRender[]): void {
    this.renders.set({ ...this.renders(), [projectId]: renders });
  }
}
