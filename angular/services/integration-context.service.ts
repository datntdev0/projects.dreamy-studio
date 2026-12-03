import { inject, Injectable, signal } from '@angular/core';

import { IntegrationStoreService } from './integration-store.service';
import { BrowserSessionView, CloudAccount } from './models/integration.models';
import { DEFAULT_CLOUD_ACCOUNTS, isBrowserConnected } from './models/integration.models';
import { AgentFeature, AgentProvider } from './models/integration.models';

@Injectable({ providedIn: 'root' })
export class IntegrationContextService {
  private readonly store = inject(IntegrationStoreService);

  readonly agentProviders = signal<AgentProvider[]>([]);
  readonly agentFeatures = signal<AgentFeature[]>([]);
  readonly cloudAccounts = signal<CloudAccount[]>(DEFAULT_CLOUD_ACCOUNTS);
  readonly browserSessions = signal<BrowserSessionView[]>([]);

  async loadBrowserSessions(): Promise<void> {
    try {
      const list = await this.store.browserSessionList();
      this.browserSessions.set(Array.isArray(list) ? list : []);
    } catch {
      this.browserSessions.set([]);
    }
  }

  async isBrowserConnected(id: string): Promise<boolean> {
    await this.loadBrowserSessions();
    const session = this.browserSessions().find((item) => item.id === id);
    return session !== undefined && isBrowserConnected(session);
  }
}
