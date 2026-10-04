import { computed, inject, Injectable, signal } from '@angular/core';

import { NovelError, toNovelError } from './models/novel.models';
import { compareWorkflowsNewestFirst, isWorkflowActive } from './models/workflow.models';
import { WorkflowControl, WorkflowDecision, WorkflowRun } from './models/workflow.models';
import { WorkflowControlTarget, WorkflowEvent } from './models/workflow.models';
import { WorkflowStartRequest } from './models/workflow.models';
import { WorkflowStoreService } from './workflow-store.service';
import { watchWorkspacePath, WorkspaceContextService } from './workspace-context.service';

function replaceRun(runs: WorkflowRun[], next: WorkflowRun): WorkflowRun[] {
  const out: WorkflowRun[] = [next];
  for (const run of runs) {
    if (run.id !== next.id) {
      out.push(run);
    }
  }
  return out.sort(compareWorkflowsNewestFirst);
}

@Injectable({ providedIn: 'root' })
export class WorkflowContextService {
  private readonly store = inject(WorkflowStoreService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly records = signal<WorkflowRun[]>([]);
  private epoch = 0;

  readonly loaded = signal(false);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly error = signal<NovelError | null>(null);
  readonly runs = this.records.asReadonly();
  readonly active = computed(this.buildActive.bind(this));
  readonly reviewCount = computed(this.buildReviewCount.bind(this));

  constructor() {
    watchWorkspacePath(this.workspace.current, this.applyWorkspace.bind(this));
  }

  runById(id: number | null): WorkflowRun | null {
    for (const run of this.records()) {
      if (run.id === id) {
        return run;
      }
    }
    return null;
  }

  async ensureLoaded(): Promise<void> {
    if (!this.loaded() && !this.loading()) {
      await this.load();
    }
  }

  async load(): Promise<void> {
    const epoch = this.epoch;
    this.loading.set(true);
    this.error.set(null);
    try {
      const runs = await this.store.list();
      if (epoch === this.epoch) {
        this.records.set([...runs].sort(compareWorkflowsNewestFirst));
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

  start(request: WorkflowStartRequest): Promise<WorkflowRun | null> {
    return this.apply(this.store.start(request));
  }

  control(
    runId: number,
    action: WorkflowControl,
    target: WorkflowControlTarget = {},
  ): Promise<WorkflowRun | null> {
    return this.apply(this.store.control(runId, action, target));
  }

  resolve(
    runId: number,
    reviewId: number,
    decision: WorkflowDecision,
  ): Promise<WorkflowRun | null> {
    return this.apply(this.store.resolve(runId, reviewId, decision));
  }

  async clearHistory(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.store.historyClear();
      await this.load();
    } catch (cause) {
      this.error.set(toNovelError(cause));
    } finally {
      this.busy.set(false);
    }
  }

  reset(): void {
    this.epoch += 1;
    this.records.set([]);
    this.loaded.set(false);
    this.loading.set(false);
    this.busy.set(false);
    this.error.set(null);
  }

  private async apply(request: Promise<WorkflowRun>): Promise<WorkflowRun | null> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const run = await request;
      this.records.set(replaceRun(this.records(), run));
      return run;
    } catch (cause) {
      this.error.set(toNovelError(cause));
      return null;
    } finally {
      this.busy.set(false);
    }
  }

  private buildActive(): WorkflowRun[] {
    return this.records().filter(isWorkflowActive);
  }

  private buildReviewCount(): number {
    let count = 0;
    for (const run of this.records()) {
      count += run.reviews.length;
    }
    return count;
  }

  private applyWorkspace(path: string | null): void {
    this.reset();
    if (path !== null) {
      void this.subscribe();
      void this.load();
    }
  }

  private async subscribe(): Promise<void> {
    try {
      await this.store.subscribe(this.applyEvent.bind(this, this.epoch));
    } catch (cause) {
      this.error.set(toNovelError(cause));
    }
  }

  private applyEvent(epoch: number, event: WorkflowEvent): void {
    if (epoch === this.epoch && event.type === 'runUpdated') {
      this.records.set(replaceRun(this.records(), event.run));
    }
  }
}
