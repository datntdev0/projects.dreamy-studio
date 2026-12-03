import { effect, EffectRef, inject, Injectable, Signal, signal, untracked } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { CurrentWorkspace, EnterOutcome } from './models/workspace.models';

export type WorkspacePathHandler = (path: string | null) => void;

class WorkspacePathWatcher {
  private lastPath: string | null | undefined = undefined;

  constructor(
    private readonly current: Signal<CurrentWorkspace | null>,
    private readonly handler: WorkspacePathHandler,
  ) {}

  sync(): void {
    const path = this.current()?.path ?? null;
    untracked(this.apply.bind(this, path));
  }

  private apply(path: string | null): void {
    if (path === this.lastPath) {
      return;
    }
    this.lastPath = path;
    this.handler(path);
  }
}

export function watchWorkspacePath(
  current: Signal<CurrentWorkspace | null>,
  handler: WorkspacePathHandler,
): EffectRef {
  const watcher = new WorkspacePathWatcher(current, handler);
  return effect(watcher.sync.bind(watcher));
}

@Injectable({ providedIn: 'root' })
export class WorkspaceContextService {
  private readonly ipc = inject(DesktopIpcService);
  private readonly opened = signal<CurrentWorkspace | null>(null);

  readonly current = this.opened.asReadonly();

  async restore(): Promise<CurrentWorkspace | null> {
    const current = await this.ipc.invoke<CurrentWorkspace | null>('workspace_current');
    this.opened.set(current);
    return current;
  }

  async enter(): Promise<EnterOutcome> {
    const outcome = await this.ipc.invoke<EnterOutcome>('workspace_enter');
    if (outcome.result === 'entered') {
      this.opened.set({ name: outcome.name, path: outcome.path });
    }
    return outcome;
  }
}
