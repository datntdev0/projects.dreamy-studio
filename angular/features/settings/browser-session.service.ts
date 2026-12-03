import { inject, Injectable, signal } from '@angular/core';
import { IntegrationStoreService } from '@services/integration-store.service';
import { BrowserInstallProgress, BrowserRuntime } from '@services/models/integration.models';
import { BrowserSessionView } from '@services/models/integration.models';
import { ipcErrorMessage } from '@shared/desktop/desktop-ipc-error';
import { DialogService } from '@shared/dialogs/dialog.service';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { patchById, updateById, withoutValue, withValueLast } from '@shared/utils/collection';

function mergeRuntime(
  change: Partial<BrowserRuntime>,
  view: BrowserSessionView,
): BrowserSessionView {
  return { ...view, runtime: { ...view.runtime, ...change } };
}

@Injectable({ providedIn: 'root' })
export class BrowserSessionService {
  private readonly store = inject(IntegrationStoreService);
  private readonly dialogs = inject(DialogService);
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);

  readonly sessions = signal<BrowserSessionView[]>([]);
  readonly busy = signal<string[]>([]);
  readonly awaitingSignIn = signal<string[]>([]);

  async load(): Promise<void> {
    try {
      const list = await this.store.browserSessionList();
      this.sessions.set(Array.isArray(list) ? list : []);
    } catch {
      this.sessions.set([]);
    }
  }

  async isConnected(id: string): Promise<boolean> {
    await this.load();
    const session = this.find(id);
    return session?.status === 'signedIn' && session.runtime.state === 'installed';
  }

  async install(id: string): Promise<void> {
    const session = this.find(id);
    if (!session || session.runtime.state === 'downloading') {
      return;
    }
    this.patchRuntime(id, { state: 'downloading', receivedBytes: 0, error: '' });
    try {
      this.replace(
        await this.store.browserSessionInstall(id, this.onInstallProgress.bind(this, id)),
      );
    } catch (error) {
      this.patchRuntime(id, { state: 'error', error: this.describe(error) });
    }
  }

  async cancelInstall(id: string): Promise<void> {
    try {
      await this.store.browserSessionInstallCancel(id);
    } catch (error) {
      this.fail(error);
    }
  }

  async connect(id: string): Promise<void> {
    const view = await this.run(id, this.store.browserSessionConnect.bind(this.store));
    if (view) {
      this.replace(view);
      this.awaitingSignIn.update((ids) => withValueLast(ids, id));
    }
  }

  async check(id: string): Promise<void> {
    const previous = this.find(id);
    if (!previous || previous.status === 'checking') {
      return;
    }
    this.patch(id, { status: 'checking', error: '' });
    const view = await this.run(id, this.store.browserSessionCheck.bind(this.store));
    this.replace(view ?? previous);
    if (view?.status === 'signedIn') {
      this.awaitingSignIn.update((ids) => withoutValue(ids, id));
    }
  }

  async openWindow(id: string): Promise<void> {
    await this.run(id, this.store.browserSessionOpenWindow.bind(this.store));
  }

  async disconnect(id: string): Promise<void> {
    const session = this.find(id);
    if (!session) {
      return;
    }
    await this.dialogs.ask({
      title: this.languageService.translate('settings.cloud.browser.disconnect.title', {
        name: session.name,
      }),
      eyebrow: this.languageService.translate('settings.cloud.browser.title'),
      items: [{ name: session.name, meta: session.accountHint || session.site, icon: 'globe' }],
      warning: this.languageService.translate('settings.cloud.browser.disconnect.warning'),
      confirmLabel: this.languageService.translate('settings.cloud.browser.disconnect'),
      confirmIcon: 'trash',
      cancelLabel: this.languageService.translate('settings.cloud.cancel'),
      tone: 'danger',
      onConfirm: this.performDisconnect.bind(this, id),
    });
  }

  async setShowWindow(id: string, show: boolean): Promise<void> {
    const previous = this.find(id);
    if (!previous || previous.showWindow === show) {
      return;
    }
    this.patch(id, { showWindow: show });
    try {
      this.replace(await this.store.browserSessionShowWindowSet(id, show));
    } catch (error) {
      this.patch(id, { showWindow: previous.showWindow });
      this.fail(error);
    }
  }

  private async performDisconnect(id: string): Promise<void> {
    try {
      this.replace(await this.store.browserSessionDisconnect(id));
      this.awaitingSignIn.update((ids) => withoutValue(ids, id));
    } catch (error) {
      throw new Error(this.describe(error), { cause: error });
    }
  }

  private async run<TResult>(
    id: string,
    request: (id: string) => Promise<TResult>,
  ): Promise<TResult | null> {
    this.busy.update((ids) => withValueLast(ids, id));
    try {
      return await request(id);
    } catch (error) {
      this.fail(error);
      return null;
    } finally {
      this.busy.update((ids) => withoutValue(ids, id));
    }
  }

  private find(id: string): BrowserSessionView | undefined {
    return this.sessions().find((session) => session.id === id);
  }

  private replace(view: BrowserSessionView | undefined): void {
    if (view) {
      this.sessions.update((list) => list.map((item) => (item.id === view.id ? view : item)));
    }
  }

  private patch(id: string, change: Partial<BrowserSessionView>): void {
    this.sessions.update((list) => patchById(list, id, change));
  }

  private patchRuntime(id: string, change: Partial<BrowserRuntime>): void {
    this.sessions.update((list) => updateById(list, id, mergeRuntime.bind(null, change)));
  }

  private onInstallProgress(id: string, progress: BrowserInstallProgress): void {
    if (this.find(id)?.runtime.state === 'downloading') {
      this.patchRuntime(id, progress);
    }
  }

  private fail(error: unknown): void {
    this.toasts.show(this.describe(error), 'danger');
  }

  private describe(error: unknown): string {
    return ipcErrorMessage(error) ?? this.languageService.translate('settings.cloud.unknownError');
  }
}
