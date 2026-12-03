import { Provider, signal } from '@angular/core';
import { IntegrationContextService } from '@services/integration-context.service';
import {
  BrowserSessionView,
  CloudAccount,
  DEFAULT_CLOUD_ACCOUNTS,
} from '@services/models/integration.models';
import {
  AgentFeature,
  AgentProvider,
  isBrowserConnected,
} from '@services/models/integration.models';

import { AGENT_FEATURES, AGENT_PROVIDERS } from './settings-agents.mocks';
import { GOOGLE_FLOW_SESSION } from './settings-browser.mocks';

export interface IntegrationScenario {
  agentProviders?: AgentProvider[];
  agentFeatures?: AgentFeature[];
  cloudAccounts?: CloudAccount[];
  browserSessions?: BrowserSessionView[];
}

function isSessionConnected(sessions: () => BrowserSessionView[], id: string): Promise<boolean> {
  const session = sessions().find((item) => item.id === id);
  return Promise.resolve(session !== undefined && isBrowserConnected(session));
}

export function integrationContextProvider(scenario: IntegrationScenario = {}): Provider {
  const sessions = signal(scenario.browserSessions ?? [GOOGLE_FLOW_SESSION]);
  const mock: Partial<IntegrationContextService> = {
    agentProviders: signal(scenario.agentProviders ?? AGENT_PROVIDERS),
    agentFeatures: signal(scenario.agentFeatures ?? AGENT_FEATURES),
    cloudAccounts: signal(scenario.cloudAccounts ?? DEFAULT_CLOUD_ACCOUNTS),
    browserSessions: sessions,
    loadBrowserSessions: () => Promise.resolve(),
    isBrowserConnected: isSessionConnected.bind(null, sessions),
  };
  return { provide: IntegrationContextService, useValue: mock };
}
