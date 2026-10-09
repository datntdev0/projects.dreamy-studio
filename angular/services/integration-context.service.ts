import { Injectable, signal } from '@angular/core';

import { CloudAccount, DEFAULT_CLOUD_ACCOUNTS } from './models/integration.models';
import { AgentFeature, AgentProvider } from './models/integration.models';

@Injectable({ providedIn: 'root' })
export class IntegrationContextService {
  readonly agentProviders = signal<AgentProvider[]>([]);
  readonly agentFeatures = signal<AgentFeature[]>([]);
  readonly cloudAccounts = signal<CloudAccount[]>(DEFAULT_CLOUD_ACCOUNTS);
}
