import { inject, signal, WritableSignal } from '@angular/core';
import { BackendStoreService, BackendTarget } from '@services/backend-store.service';
import { BackendDevice, BackendGpu, BackendServer } from '@services/models/backend.models';
import { BackendView, NO_GPU, NO_SERVER, TtsModel } from '@services/models/backend.models';
import { ipcErrorMessage } from '@shared/desktop/desktop-ipc-error';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { patchById } from '@shared/utils/collection';
import { delay } from '@shared/utils/time';

import { BackendHost } from './settings.backend.host';

const POLL_MS = 1000;

export abstract class BackendStore<V extends BackendView = BackendView> implements BackendHost {
  protected readonly store = inject(BackendStoreService);
  protected readonly languageService = inject(LanguageService);
  protected readonly toasts = inject(ToastService);
  protected abstract readonly target: BackendTarget;
  private polling = false;

  readonly server = signal<BackendServer>(NO_SERVER);
  readonly gpu = signal<BackendGpu>(NO_GPU);
  readonly device = signal<BackendDevice>('cpu');
  readonly modelsDir = signal('');
  abstract readonly models: WritableSignal<TtsModel[]>;
  readonly checking = signal(false);

  async load(): Promise<void> {
    await this.refresh();
    this.pollWhileBusy();
  }

  async check(): Promise<void> {
    if (this.checking() || this.server().status === 'starting') {
      return;
    }
    this.checking.set(true);
    await this.refreshStatus();
    this.checking.set(false);
  }

  async downloadModel(id: string): Promise<void> {
    this.patchModel(id, { state: 'downloading', receivedBytes: 0, error: '' });
    this.pollWhileBusy();
    await this.run(this.store.downloadModel(this.target, id));
  }

  async cancelModel(id: string): Promise<void> {
    await this.run(this.store.cancelModel(this.target, id));
  }

  async removeModel(id: string): Promise<void> {
    await this.run(this.store.removeModel(this.target, id));
  }

  protected async run(task: Promise<void>): Promise<boolean> {
    let succeeded = true;
    try {
      await task;
    } catch (error) {
      succeeded = false;
      this.fail(error, 'settings.backend.failed');
    }
    await this.refresh();
    return succeeded;
  }

  protected applyView(view: V): void {
    this.server.set(view.server);
    this.gpu.set(view.gpu);
    this.device.set(view.device);
    this.modelsDir.set(view.modelsDir);
  }

  protected abstract toView(raw: Partial<V> | null | undefined): V;

  protected async refresh(): Promise<boolean> {
    const [status, models] = await Promise.all([this.refreshStatus(), this.refreshModels()]);
    return status && models;
  }

  protected fail(error: unknown, fallback: LanguageKey): void {
    this.toasts.show(ipcErrorMessage(error) ?? this.languageService.translate(fallback), 'danger');
  }

  private async refreshStatus(): Promise<boolean> {
    let succeeded = true;
    let raw: Partial<V> | null | undefined;
    try {
      raw = await this.store.status<V>(this.target);
    } catch {
      succeeded = false;
    }
    this.applyView(this.toView(raw));
    return succeeded;
  }

  private async refreshModels(): Promise<boolean> {
    try {
      this.models.set(await this.store.listModels(this.target));
      return true;
    } catch {
      this.models.set([]);
      return false;
    }
  }

  private patchModel(id: string, change: Partial<TtsModel>): void {
    this.models.update((models) => patchById(models, id, change));
  }

  private isBusy(): boolean {
    return (
      this.server().status === 'starting' ||
      this.models().some((model) => model.state === 'downloading')
    );
  }

  protected pollWhileBusy(): void {
    if (this.polling || !this.isBusy()) {
      return;
    }
    this.polling = true;
    void this.pollLoop();
  }

  private async pollLoop(): Promise<void> {
    let healthy = true;
    while (healthy && this.isBusy()) {
      await delay(POLL_MS);
      healthy = await this.refresh();
    }
    this.polling = false;
  }
}
