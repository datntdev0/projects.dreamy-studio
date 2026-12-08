import { MainPage } from '@pages/main/main.page';
import type { Meta, StoryObj } from '@storybook/angular-vite';

import { click, waitFor } from './novel-screen.helpers';
import { withProjects } from './project-management.mocks';
import { openProjectModule } from './project-screen.helpers';
import { STORYBOARD_PROJECT } from './storyboard.fixtures';

const meta: Meta<MainPage> = {
  title: 'Screens/Preproduction/Storyboard',
  component: MainPage,
  parameters: { layout: 'fullscreen' },
};

export default meta;

type Story = StoryObj<MainPage>;

function storyboardScreen(): ReturnType<typeof withProjects> {
  return withProjects({ modules: ['storyboard', 'scripting'] });
}

async function openStoryboard(root: HTMLElement): Promise<void> {
  await openProjectModule(root, STORYBOARD_PROJECT, 'storyboard');
  await waitFor(root, '[data-testid="sb-root"]');
}

async function openChapter(root: HTMLElement, chapterId: string, sceneId: string): Promise<void> {
  await openStoryboard(root);
  await click(root, `[data-testid="sb-chapter"][data-chapter-id="${chapterId}"]`);
  await waitFor(root, `[data-testid="sb-scene"][data-scene-id="${sceneId}"]`);
}

export const Default: Story = {
  ...storyboardScreen(),
  play: async ({ canvasElement }) => {
    await openStoryboard(canvasElement);
  },
};

export const Stale: Story = {
  ...storyboardScreen(),
  play: async ({ canvasElement }) => {
    await openChapter(canvasElement, 'ch2', 's2-2');
  },
};

export const Empty: Story = {
  ...storyboardScreen(),
  play: async ({ canvasElement }) => {
    await openChapter(canvasElement, 'ch3', 's3-1');
  },
};

export const HifiSceneAssets: Story = {
  ...storyboardScreen(),
  play: async ({ canvasElement }) => {
    await openStoryboard(canvasElement);
    await click(canvasElement, '[data-testid="sb-tab-hifi"]');
    await waitFor(canvasElement, '[data-testid="sb-hf-looks"]');
  },
};
