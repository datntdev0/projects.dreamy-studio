import { computed, inject, Injectable, signal } from '@angular/core';
import { BackendContextService } from '@services/backend-context.service';
import { RemoteView, toRemoteView } from '@services/models/backend.models';

import { BackendStore } from './settings.backend.store';

@Injectable({ providedIn: 'root' })
export class RemoteBackendService extends BackendStore<RemoteView> {
  private readonly context = inject(BackendContextService);
  protected readonly target = 'remote';

  readonly url = signal('');
  readonly keyHint = signal('');
  readonly active = this.context.remoteActive;
  readonly models = this.context.remoteModels;
  readonly connected = computed(this.isConnected.bind(this));

  async connect(url: string, apiKey: string): Promise<boolean> {
    this.server.update((server) => ({ ...server, status: 'starting', error: '' }));
    let succeeded = true;
    try {
      this.applyView(await this.store.connectRemote(url, apiKey));
    } catch (error) {
      succeeded = false;
      this.fail(error, 'settings.remote.msg.failed');
    }
    await this.refresh();
    return succeeded;
  }

  async disconnect(): Promise<void> {
    await this.run(this.store.disconnectRemote());
  }

  async setActive(active: boolean): Promise<void> {
    if (active && !this.connected()) {
      return;
    }
    this.active.set(active);
    await this.run(this.store.setRemoteActive(active));
  }

  protected toView(raw: Partial<RemoteView> | null | undefined): RemoteView {
    return toRemoteView(raw);
  }

  protected override applyView(view: RemoteView): void {
    super.applyView(view);
    this.url.set(view.url);
    this.keyHint.set(view.keyHint);
    this.active.set(view.active);
  }

  private isConnected(): boolean {
    return this.server().status === 'running';
  }
}
