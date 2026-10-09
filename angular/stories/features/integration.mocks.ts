import { Provider, signal } from '@angular/core';
import { IntegrationContextService } from '@services/integration-context.service';
import { CloudAccount, DEFAULT_CLOUD_ACCOUNTS } from '@services/models/integration.models';
import { AgentFeature, AgentProvider } from '@services/models/integration.models';

import { AGENT_FEATURES, AGENT_PROVIDERS } from './settings-agents.mocks';

export interface IntegrationScenario {
  agentProviders?: AgentProvider[];
  agentFeatures?: AgentFeature[];
  cloudAccounts?: CloudAccount[];
}

export function integrationContextProvider(scenario: IntegrationScenario = {}): Provider {
  const mock: Partial<IntegrationContextService> = {
    agentProviders: signal(scenario.agentProviders ?? AGENT_PROVIDERS),
    agentFeatures: signal(scenario.agentFeatures ?? AGENT_FEATURES),
    cloudAccounts: signal(scenario.cloudAccounts ?? DEFAULT_CLOUD_ACCOUNTS),
  };
  return { provide: IntegrationContextService, useValue: mock };
}
