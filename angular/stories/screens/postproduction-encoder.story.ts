import { MainPage } from '@pages/main/main.page';
import type { Meta, StoryObj } from '@storybook/angular-vite';

import { ENCODER_PROJECT, EncoderVariant } from './encoder.fixtures';
import { click, waitFor } from './novel-screen.helpers';
import { withProjects } from './project-management.mocks';
import { openProjectModule } from './project-screen.helpers';

const meta: Meta<MainPage> = {
  title: 'Screens/Postproduction/Encoder',
  component: MainPage,
  parameters: { layout: 'fullscreen' },
};

export default meta;

type Story = StoryObj<MainPage>;

function encoderScreen(variant: EncoderVariant = 'default'): ReturnType<typeof withProjects> {
  return withProjects({ modules: ['exporter'], encoderVariant: variant });
}

async function openEncoder(root: HTMLElement): Promise<void> {
  await openProjectModule(root, ENCODER_PROJECT, 'exporter');
  await waitFor(root, '[data-testid="encoder-root"]');
}

async function openTimeline(root: HTMLElement): Promise<void> {
  await openEncoder(root);
  await waitFor(root, '[data-testid="encoder-clip"]');
}

function pressClip(root: HTMLElement, clipId: string): void {
  const clip = root.querySelector(`[data-testid="encoder-clip"][data-clip-id="${clipId}"]`);
  clip?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
  clip?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }));
}

export const Default: Story = {
  ...encoderScreen(),
  play: async ({ canvasElement }) => {
    await openTimeline(canvasElement);
  },
};

export const ClipSelected: Story = {
  ...encoderScreen(),
  play: async ({ canvasElement }) => {
    await openTimeline(canvasElement);
    pressClip(canvasElement, 'c9');
    await waitFor(canvasElement, '[data-testid="encoder-inspector-clip"]');
  },
};

export const TitleSelected: Story = {
  ...encoderScreen(),
  play: async ({ canvasElement }) => {
    await openTimeline(canvasElement);
    pressClip(canvasElement, 'c12');
    await waitFor(canvasElement, '[data-testid="encoder-inspector-text"]');
  },
};

export const OverlayImage: Story = {
  ...encoderScreen('overlay'),
  play: async ({ canvasElement }) => {
    await openTimeline(canvasElement);
    pressClip(canvasElement, 'c22');
    await waitFor(canvasElement, '[data-testid="encoder-inspector-transform"]');
    await click(canvasElement, '[data-testid="encoder-inspector-start"]');
    await waitFor(canvasElement, '[data-testid="encoder-monitor-box"]');
  },
};

export const ManyTracks: Story = {
  ...encoderScreen('manyTracks'),
  play: async ({ canvasElement }) => {
    await openTimeline(canvasElement);
    await waitFor(canvasElement, '[data-testid="encoder-track-head"][data-track-id="a4"]');
  },
};

export const Playing: Story = {
  ...encoderScreen(),
  play: async ({ canvasElement }) => {
    await openTimeline(canvasElement);
    await click(canvasElement, '[data-testid="encoder-play"]');
  },
};

export const ExportDialog: Story = {
  ...encoderScreen(),
  play: async ({ canvasElement }) => {
    await openTimeline(canvasElement);
    await click(canvasElement, '[data-testid="encoder-export-btn"]');
    await waitFor(canvasElement, '[data-testid="encoder-export-modal"]');
  },
};

export const AssembleDialog: Story = {
  ...encoderScreen(),
  play: async ({ canvasElement }) => {
    await openTimeline(canvasElement);
    await click(canvasElement, '[data-testid="encoder-bar-assemble-btn"]');
    await waitFor(canvasElement, '[data-testid="encoder-assemble-modal"]');
    await waitFor(canvasElement, '[data-testid="encoder-assemble-warning"]');
  },
};

export const Rendering: Story = {
  ...encoderScreen('rendering'),
  play: async ({ canvasElement }) => {
    await openTimeline(canvasElement);
    await click(canvasElement, '[data-testid="encoder-renders-btn"]');
    await waitFor(canvasElement, '[data-testid="encoder-renders-list"]');
  },
};

export const Empty: Story = {
  ...encoderScreen('empty'),
  play: async ({ canvasElement }) => {
    await openEncoder(canvasElement);
    await waitFor(canvasElement, '[data-testid="encoder-empty"]');
  },
};
