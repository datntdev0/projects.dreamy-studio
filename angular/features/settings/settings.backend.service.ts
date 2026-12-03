import { inject, Injectable } from '@angular/core';
import { BackendContextService } from '@services/backend-context.service';
import { BackendView, toView } from '@services/models/backend.models';

import { BackendStore } from './settings.backend.store';

@Injectable({ providedIn: 'root' })
export class BackendService extends BackendStore {
  protected readonly target = 'local';

  readonly models = inject(BackendContextService).localModels;

  async restart(): Promise<void> {
    if (this.server().status === 'starting') {
      return;
    }
    this.markStarting();
    await this.run(this.store.restart());
  }

  async openLogs(): Promise<void> {
    await this.open(this.store.openLogs());
  }

  async openModelsDir(): Promise<void> {
    await this.open(this.store.openModelsDir());
  }

  protected toView(raw: Partial<BackendView> | null | undefined): BackendView {
    return toView(raw);
  }

  private markStarting(): void {
    this.server.update((server) => ({ ...server, status: 'starting', error: '' }));
    this.pollWhileBusy();
  }

  private async open(task: Promise<void>): Promise<void> {
    try {
      await task;
    } catch {
      this.toasts.show(this.languageService.translate('settings.general.openFailed'), 'danger');
    }
  }
}
