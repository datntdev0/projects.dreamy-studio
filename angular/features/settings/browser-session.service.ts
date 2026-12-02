import { inject, Injectable, signal } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';
import { ipcErrorMessage } from '@shared/desktop/desktop-ipc-error';
import { DialogService } from '@shared/dialogs/dialog.service';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

// prettier-ignore
import { BrowserInstallProgress, BrowserRuntime, BrowserSessionView } from './browser-session.models';

function withoutId(ids: string[], id: string): string[] {
  return ids.filter((item) => item !== id);
}

function withId(ids: string[], id: string): string[] {
  return [...withoutId(ids, id), id];
}

@Injectable({ providedIn: 'root' })
export class BrowserSessionService {
  private readonly ipc = inject(DesktopIpcService);
  private readonly dialogs = inject(DialogService);
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);

  readonly sessions = signal<BrowserSessionView[]>([]);
  readonly busy = signal<string[]>([]);
  readonly awaitingSignIn = signal<string[]>([]);

  async load(): Promise<void> {
    try {
      const list = await this.ipc.invoke<BrowserSessionView[] | undefined>('browser_session_list');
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
    const onProgress = this.ipc.channel<BrowserInstallProgress>(
      this.onInstallProgress.bind(this, id),
    );
    try {
      this.replace(
        await this.ipc.invoke<BrowserSessionView>('browser_session_install', { id, onProgress }),
      );
    } catch (error) {
      this.patchRuntime(id, { state: 'error', error: this.describe(error) });
    }
  }

  async cancelInstall(id: string): Promise<void> {
    try {
      await this.ipc.invoke<void>('browser_session_install_cancel', { id });
    } catch (error) {
      this.fail(error);
    }
  }

  async connect(id: string): Promise<void> {
    const view = await this.run<BrowserSessionView>(id, 'browser_session_connect');
    if (view) {
      this.replace(view);
      this.awaitingSignIn.update((ids) => withId(ids, id));
    }
  }

  async check(id: string): Promise<void> {
    const previous = this.find(id);
    if (!previous || previous.status === 'checking') {
      return;
    }
    this.patch(id, { status: 'checking', error: '' });
    const view = await this.run<BrowserSessionView>(id, 'browser_session_check');
    this.replace(view ?? previous);
    if (view?.status === 'signedIn') {
      this.awaitingSignIn.update((ids) => withoutId(ids, id));
    }
  }

  async openWindow(id: string): Promise<void> {
    await this.run<void>(id, 'browser_session_open_window');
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
      this.replace(
        await this.ipc.invoke<BrowserSessionView>('browser_session_show_window_set', { id, show }),
      );
    } catch (error) {
      this.patch(id, { showWindow: previous.showWindow });
      this.fail(error);
    }
  }

  private async performDisconnect(id: string): Promise<void> {
    try {
      this.replace(await this.ipc.invoke<BrowserSessionView>('browser_session_disconnect', { id }));
      this.awaitingSignIn.update((ids) => withoutId(ids, id));
    } catch (error) {
      throw new Error(this.describe(error), { cause: error });
    }
  }

  private async run<TResult>(id: string, command: string): Promise<TResult | null> {
    this.busy.update((ids) => withId(ids, id));
    try {
      return await this.ipc.invoke<TResult>(command, { id });
    } catch (error) {
      this.fail(error);
      return null;
    } finally {
      this.busy.update((ids) => withoutId(ids, id));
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
    this.sessions.update((list) =>
      list.map((item) => (item.id === id ? { ...item, ...change } : item)),
    );
  }

  private patchRuntime(id: string, change: Partial<BrowserRuntime>): void {
    this.sessions.update((list) =>
      list.map((item) =>
        item.id === id ? { ...item, runtime: { ...item.runtime, ...change } } : item,
      ),
    );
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
