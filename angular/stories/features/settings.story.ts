import { SettingsDialog } from '@features/settings/_dialogs/settings.dialog';
import { SettingsSectionId } from '@features/settings/settings.models';
import { AgentFeature } from '@services/models/integration.models';
import type { Meta, StoryObj } from '@storybook/angular-vite';

import { ipcProvider } from '../screens/screen.mocks';
import { integrationContextProvider } from './integration.mocks';
import { CURRENT_WORKSPACE, settingsProvider, withProviders, workspaceProvider } from './mocks';
import {
  AGENT_FEATURES,
  agentProviders,
  AgentsScenario,
  agentsServiceProvider,
} from './settings-agents.mocks';
import { backendServiceProvider, remoteBackendServiceProvider } from './settings-backend.mocks';
import { browserSessionServiceProvider } from './settings-browser.mocks';
import { cloudServiceProvider } from './settings-cloud.mocks';

const ASSISTANT_FEATURES: AgentFeature[] = AGENT_FEATURES.map((item) =>
  item.id === 'assistant' ? { ...item, provider: 'claude', model: 'opus', effort: 'high' } : item,
);

interface SettingsStoryOptions {
  agents?: AgentsScenario;
  features?: AgentFeature[];
}

function settings(
  section: SettingsSectionId,
  options: SettingsStoryOptions = {},
): StoryObj<SettingsDialog> {
  const agents = options.agents ?? {};
  return withProviders([
    ipcProvider({}),
    settingsProvider({ section }),
    workspaceProvider({ current: CURRENT_WORKSPACE }),
    integrationContextProvider({
      agentProviders: agentProviders(agents.install),
      agentFeatures: options.features ?? AGENT_FEATURES,
    }),
    agentsServiceProvider(agents),
    backendServiceProvider(),
    remoteBackendServiceProvider(),
    cloudServiceProvider(),
    browserSessionServiceProvider(),
  ]);
}

const meta: Meta<SettingsDialog> = {
  title: 'Features/Settings',
  component: SettingsDialog,
  parameters: { layout: 'fullscreen' },
};

export default meta;

type Story = StoryObj<SettingsDialog>;

export const Default: Story = settings('general', { features: ASSISTANT_FEATURES });

export const AgentsNotInstalled: Story = settings('agents', { agents: { install: 'missing' } });

export const AgentsDownloadFailed: Story = settings('agents', { agents: { install: 'failed' } });

export const AgentsUsageLimited: Story = settings('agents', { agents: { usage: 'limited' } });

export const AgentsUsageFailed: Story = settings('agents', { agents: { usage: 'failed' } });

export const Prompts: Story = settings('prompts');

export const Styles: Story = settings('styles');
