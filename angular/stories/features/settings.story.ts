import { SettingsDialog } from '@features/settings/components/settings.dialog';
import { SettingsSectionId } from '@features/settings/settings.models';
import { LlmFeature } from '@services/models/integration.models';
import type { Meta, StoryObj } from '@storybook/angular-vite';

import { click, waitFor } from '../screens/novel-screen.helpers';
import { ipcProvider } from '../screens/screen.mocks';
import { artStyleHandlers, ArtStyleScenario } from './artstyle.mocks';
import { CURRENT_WORKSPACE, settingsProvider, withProviders, workspaceProvider } from './mocks';
import { backendServiceProvider, remoteBackendServiceProvider } from './settings-backend.mocks';
import { browserSessionServiceProvider } from './settings-browser.mocks';
import { cloudServiceProvider } from './settings-cloud.mocks';
import { LLM_FEATURES, llmProviders, LlmScenario, llmServiceProvider } from './settings-llm.mocks';

const ASSISTANT_FEATURES: LlmFeature[] = LLM_FEATURES.map((item) =>
  item.id === 'assistant' ? { ...item, provider: 'claude', model: 'opus', effort: 'high' } : item,
);

interface SettingsStoryOptions {
  llm?: LlmScenario;
  artStyles?: ArtStyleScenario;
  features?: LlmFeature[];
}

function settings(
  section: SettingsSectionId,
  options: SettingsStoryOptions = {},
): StoryObj<SettingsDialog> {
  const llm = options.llm ?? {};
  return withProviders([
    ipcProvider(artStyleHandlers(options.artStyles)),
    settingsProvider({ section }),
    workspaceProvider({ current: CURRENT_WORKSPACE }),
    llmServiceProvider(llmProviders(llm.install), options.features ?? LLM_FEATURES, llm),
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

export const LlmNotInstalled: Story = settings('llm', { llm: { install: 'missing' } });

export const LlmDownloadFailed: Story = settings('llm', { llm: { install: 'failed' } });

export const LlmUsageLimited: Story = settings('llm', { llm: { usage: 'limited' } });

export const LlmUsageFailed: Story = settings('llm', { llm: { usage: 'failed' } });

export const ArtStylePreviewFailed: Story = {
  ...settings('artStyles', { features: ASSISTANT_FEATURES, artStyles: { previewFails: true } }),
  play: async ({ canvasElement }) => {
    await click(canvasElement, '[data-testid="tab-sheet"]');
    await click(canvasElement, '[data-testid="art-recipe-sheet-run"]');
    await waitFor(canvasElement, '[data-testid="art-recipe-sheet-error"]');
  },
};
