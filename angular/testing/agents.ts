import { TestBed } from '@angular/core/testing';
import { IntegrationContextService } from '@services/integration-context.service';
import { AgentCapability, AgentFeature, AgentProvider } from '@services/models/integration.models';
import { uncheckedAgentProvider } from '@services/models/integration.models';

function agentProviderOf(capability: AgentCapability): AgentProvider {
  return {
    ...uncheckedAgentProvider({
      id: 'claude',
      name: 'Claude',
      command: 'claude',
      caps: [capability],
      profileEnv: null,
      profileDir: null,
      loginCommand: 'claude login',
      canLogout: false,
      canDetectLogin: false,
      install: { state: 'installed', receivedBytes: 0, totalBytes: 0, error: '', version: '1.0.0' },
    }),
    status: 'ok',
    signedIn: true,
    version: '1.0.0',
  };
}

function agentFeatureOf(capability: AgentCapability): AgentFeature {
  return { id: capability, provider: 'claude', model: 'sonnet', effort: 'high', args: '' };
}

export function assignAgent(capability: AgentCapability): void {
  const integration = TestBed.inject(IntegrationContextService);
  integration.agentProviders.set([agentProviderOf(capability)]);
  integration.agentFeatures.set([agentFeatureOf(capability)]);
}
