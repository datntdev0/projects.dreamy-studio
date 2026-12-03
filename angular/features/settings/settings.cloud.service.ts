import { inject, Injectable, signal } from '@angular/core';
import { IntegrationContextService } from '@services/integration-context.service';
import { IntegrationStoreService } from '@services/integration-store.service';
import { CLOUD_DISCONNECTED, CloudAccount } from '@services/models/integration.models';
import { CloudCacheStatus, CloudCheckResult } from '@services/models/integration.models';
import { DEFAULT_CLOUD_ACCOUNTS, keyHintOf } from '@services/models/integration.models';
import { mergeCloudCatalogue } from '@services/models/integration.models';
import { ipcErrorMessage } from '@shared/desktop/desktop-ipc-error';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { patchById } from '@shared/utils/collection';
import { localeTimeOf } from '@shared/utils/time';

@Injectable({ providedIn: 'root' })
export class CloudService {
  private readonly store = inject(IntegrationStoreService);
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  private readonly context = inject(IntegrationContextService);

  readonly accounts = this.context.cloudAccounts;
  readonly cache = signal<CloudCacheStatus | null>(null);
  readonly clearingCache = signal(false);

  async load(): Promise<void> {
    try {
      const list = await this.store.cloudAccountList();
      this.accounts.set(mergeCloudCatalogue(Array.isArray(list) ? list : []));
    } catch {
      this.accounts.set(DEFAULT_CLOUD_ACCOUNTS);
    }
  }

  async saveKey(id: string, key: string): Promise<boolean> {
    const value = key.trim();
    if (!value || !this.find(id)?.requiresKey) {
      return false;
    }
    try {
      await this.store.cloudAccountKeySet(id, value);
    } catch {
      this.toasts.show(this.languageService.translate('settings.cloud.saveFailed'), 'danger');
      return false;
    }
    this.patch(id, { ...CLOUD_DISCONNECTED, connected: true, keyHint: keyHintOf(value) });
    return true;
  }

  async removeKey(id: string): Promise<void> {
    if (!this.find(id)?.requiresKey) {
      return;
    }
    try {
      await this.store.cloudAccountKeyRemove(id);
    } catch {
      this.toasts.show(this.languageService.translate('settings.cloud.removeFailed'), 'danger');
      return;
    }
    this.patch(id, CLOUD_DISCONNECTED);
  }

  async check(id: string): Promise<void> {
    const account = this.find(id);
    if (!account?.connected || account.status === 'checking') {
      return;
    }
    this.patch(id, { status: 'checking', error: '' });
    try {
      const result = await this.store.cloudAccountCheck(id);
      this.patch(id, this.fromCheck(result));
    } catch (error) {
      this.patch(id, { status: 'error', error: this.describe(error) });
    }
  }

  async loadCache(): Promise<void> {
    try {
      this.cache.set((await this.store.cloudCacheStatus()) ?? null);
    } catch {
      this.cache.set(null);
    }
  }

  async clearCache(): Promise<void> {
    if (this.clearingCache()) {
      return;
    }
    this.clearingCache.set(true);
    try {
      this.cache.set((await this.store.cloudCacheClear()) ?? null);
      this.toasts.show(this.languageService.translate('settings.cloud.cache.cleared'), 'success');
    } catch {
      this.toasts.show(
        this.languageService.translate('settings.cloud.cache.clearFailed'),
        'danger',
      );
    } finally {
      this.clearingCache.set(false);
    }
  }

  async openCache(): Promise<void> {
    try {
      await this.store.cloudCacheOpen();
    } catch {
      this.toasts.show(this.languageService.translate('settings.cloud.cache.openFailed'), 'danger');
    }
  }

  private find(id: string): CloudAccount | undefined {
    return this.accounts().find((account) => account.id === id);
  }

  private patch(id: string, change: Partial<CloudAccount>): void {
    this.accounts.update((list) => patchById(list, id, change));
  }

  private fromCheck(result: CloudCheckResult | undefined): Partial<CloudAccount> {
    if (!result) {
      return { status: 'error', error: this.describe(null) };
    }
    return {
      status: result.ok ? 'ok' : 'error',
      error: result.ok ? '' : result.error,
      checkedAt: localeTimeOf(result.checkedAtMs, this.languageService.locale()),
    };
  }

  private describe(error: unknown): string {
    return ipcErrorMessage(error) ?? this.languageService.translate('settings.cloud.unknownError');
  }
}
