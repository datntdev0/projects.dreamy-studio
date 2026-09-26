import { computed, effect, inject, Injectable, Signal, signal, untracked } from '@angular/core';

import { NovelError, toNovelError } from './models/novel.models';
import { comparePipelinesNewestFirst, PipelineOwner } from './models/pipeline.models';
import { PipelineSnapshot, PipelineTotals, totalsOf } from './models/pipeline.models';
import { NovelContextService } from './novel-context.service';
import { PipelineStoreService } from './pipeline-store.service';
import { WorkspaceContextService } from './workspace-context.service';

const HISTORY_LIMIT = 50;

@Injectable({ providedIn: 'root' })
export class PipelineContextService {
  private readonly store = inject(PipelineStoreService);
  private readonly translation = inject(NovelContextService).translation;
  private readonly workspace = inject(WorkspaceContextService);
  private readonly sources = signal<Signal<PipelineSnapshot[]>[]>([]);
  private readonly records = signal<PipelineSnapshot[]>([]);
  private owners: PipelineOwner[] = [];
  private epoch = 0;
  private lastActiveCount = 0;
  private workspacePath: string | null | undefined = undefined;

  readonly loaded = signal(false);
  readonly loading = signal(false);
  readonly clearing = signal(false);
  readonly error = signal<NovelError | null>(null);
  readonly selectedId = signal<number | null>(null);
  readonly running = computed(this.buildRunning.bind(this));
  readonly totals = computed(this.buildTotals.bind(this));
  readonly history = computed(this.buildHistory.bind(this));
  readonly selected = computed(this.buildSelected.bind(this));

  constructor() {
    effect(this.syncWorkspace.bind(this));
    effect(this.syncActive.bind(this));
  }

  register(source: Signal<PipelineSnapshot[]>): void {
    if (!this.sources().includes(source)) {
      this.sources.set([...this.sources(), source]);
    }
  }

  async ensureLoaded(owners: PipelineOwner[]): Promise<void> {
    if (!this.loaded() && !this.loading()) {
      await this.load(owners);
    }
  }

  async load(owners: PipelineOwner[] = this.owners): Promise<void> {
    const epoch = this.epoch;
    this.owners = owners;
    this.loading.set(true);
    this.error.set(null);
    try {
      const lists = await Promise.all(owners.map(this.fetchHistory.bind(this)));
      if (epoch === this.epoch) {
        this.records.set(lists.flat().sort(comparePipelinesNewestFirst));
        this.loaded.set(true);
      }
    } catch (cause) {
      if (epoch === this.epoch) {
        this.error.set(toNovelError(cause));
      }
    } finally {
      if (epoch === this.epoch) {
        this.loading.set(false);
      }
    }
  }

  async clearHistory(): Promise<void> {
    this.clearing.set(true);
    this.error.set(null);
    try {
      await this.store.historyClear();
      this.selectedId.set(null);
      await this.load();
    } catch (cause) {
      this.error.set(toNovelError(cause));
    } finally {
      this.clearing.set(false);
    }
  }

  select(id: number | null): void {
    this.selectedId.set(id);
  }

  reset(): void {
    this.epoch += 1;
    this.owners = [];
    this.records.set([]);
    this.selectedId.set(null);
    this.loaded.set(false);
    this.loading.set(false);
    this.error.set(null);
    this.lastActiveCount = 0;
  }

  private fetchHistory(owner: PipelineOwner): Promise<PipelineSnapshot[]> {
    return this.store.historyList({ ...owner, limit: HISTORY_LIMIT });
  }

  private buildRunning(): PipelineSnapshot[] {
    return [...this.translation.running(), ...this.sources().flatMap(this.readSource)];
  }

  private readSource(source: Signal<PipelineSnapshot[]>): PipelineSnapshot[] {
    return source();
  }

  private buildTotals(): PipelineTotals {
    return totalsOf(this.running());
  }

  private buildHistory(): PipelineSnapshot[] {
    const active = this.running();
    const out: PipelineSnapshot[] = [];
    for (const record of this.records()) {
      out.push(active.find(this.isSamePipeline.bind(this, record)) ?? record);
    }
    for (const pipeline of active) {
      if (!out.some(this.isSamePipeline.bind(this, pipeline))) {
        out.unshift(pipeline);
      }
    }
    return out;
  }

  private buildSelected(): PipelineSnapshot | null {
    const id = this.selectedId();
    for (const pipeline of this.history()) {
      if (pipeline.id === id) {
        return pipeline;
      }
    }
    return null;
  }

  private isSamePipeline(target: PipelineSnapshot, candidate: PipelineSnapshot): boolean {
    return target.id === candidate.id;
  }

  private syncActive(): void {
    const count = this.running().length;
    untracked(this.applyActive.bind(this, count));
  }

  private applyActive(count: number): void {
    const finished = count < this.lastActiveCount;
    this.lastActiveCount = count;
    if (finished && this.loaded()) {
      void this.load();
    }
  }

  private syncWorkspace(): void {
    const path = this.workspace.current()?.path ?? null;
    untracked(this.applyWorkspace.bind(this, path));
  }

  private applyWorkspace(path: string | null): void {
    if (path !== this.workspacePath) {
      this.workspacePath = path;
      this.reset();
    }
  }
}
