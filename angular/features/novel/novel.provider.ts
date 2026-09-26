import { IntegrationContextService } from '@services/integration-context.service';
import { agentAssignmentOf, AgentCapability, isReady } from '@services/models/integration.models';

import { AnalyzeProvider } from './_components/provider-status.component';

export function buildFeatureProvider(
  integration: IntegrationContextService,
  featureId: AgentCapability,
): AnalyzeProvider {
  const assignment = agentAssignmentOf(
    integration.agentFeatures(),
    integration.agentProviders(),
    featureId,
  );
  if (!assignment) {
    return { name: '', detail: '', state: 'unset' };
  }
  const { feature, provider } = assignment;
  const effort = feature.effort ?? '—';
  return {
    name: provider.name,
    detail: `${feature.model || '—'} · ${effort}`,
    state: isReady(provider) ? 'ready' : 'unready',
  };
}
