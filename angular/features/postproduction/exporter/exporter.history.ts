import { inject, Injectable, signal } from '@angular/core';
import { ExporterTimeline } from '@services/models/exporter.models';
import { watchWorkspacePath, WorkspaceContextService } from '@services/workspace-context.service';

const HISTORY_LIMIT = 100;

interface HistoryStacks {
  past: ExporterTimeline[];
  future: ExporterTimeline[];
}

const EMPTY: HistoryStacks = { past: [], future: [] };

function pushLimited(stack: ExporterTimeline[], snapshot: ExporterTimeline): ExporterTimeline[] {
  return [...stack, snapshot].slice(-HISTORY_LIMIT);
}

export function hasContentChange(before: ExporterTimeline, after: ExporterTimeline): boolean {
  return (
    before.clips !== after.clips ||
    before.tracks !== after.tracks ||
    before.sequence !== after.sequence
  );
}

@Injectable({ providedIn: 'root' })
export class ExporterHistory {
  private readonly stacks = signal<Record<number, HistoryStacks>>({});

  constructor() {
    watchWorkspacePath(inject(WorkspaceContextService).current, this.reset.bind(this));
  }

  canUndo(projectId: number): boolean {
    return this.stacksOf(projectId).past.length > 0;
  }

  canRedo(projectId: number): boolean {
    return this.stacksOf(projectId).future.length > 0;
  }

  record(projectId: number, snapshot: ExporterTimeline): void {
    const stacks = this.stacksOf(projectId);
    this.store(projectId, { past: pushLimited(stacks.past, snapshot), future: [] });
  }

  undo(projectId: number, current: ExporterTimeline): ExporterTimeline | null {
    const stacks = this.stacksOf(projectId);
    const target = stacks.past[stacks.past.length - 1];
    if (!target) {
      return null;
    }
    this.store(projectId, {
      past: stacks.past.slice(0, -1),
      future: pushLimited(stacks.future, current),
    });
    return target;
  }

  redo(projectId: number, current: ExporterTimeline): ExporterTimeline | null {
    const stacks = this.stacksOf(projectId);
    const target = stacks.future[stacks.future.length - 1];
    if (!target) {
      return null;
    }
    this.store(projectId, {
      past: pushLimited(stacks.past, current),
      future: stacks.future.slice(0, -1),
    });
    return target;
  }

  clear(projectId: number): void {
    this.store(projectId, EMPTY);
  }

  private reset(): void {
    this.stacks.set({});
  }

  private stacksOf(projectId: number): HistoryStacks {
    return this.stacks()[projectId] ?? EMPTY;
  }

  private store(projectId: number, stacks: HistoryStacks): void {
    this.stacks.set({ ...this.stacks(), [projectId]: stacks });
  }
}
