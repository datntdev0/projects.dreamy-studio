import { inject, Injectable, signal } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { CurrentWorkspace, EnterOutcome } from './models/workspace.models';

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
