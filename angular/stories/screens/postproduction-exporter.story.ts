import { MainPage } from '@pages/main/main.page';
import type { Meta, StoryObj } from '@storybook/angular-vite';

import { EXPORTER_PROJECT, ExporterVariant } from './exporter.fixtures';
import { click, waitFor } from './novel-screen.helpers';
import { withProjects } from './project-management.mocks';
import { openProjectModule } from './project-screen.helpers';

const meta: Meta<MainPage> = {
  title: 'Screens/Postproduction/Exporter',
  component: MainPage,
  parameters: { layout: 'fullscreen' },
};

export default meta;

type Story = StoryObj<MainPage>;

function exporterScreen(variant: ExporterVariant = 'default'): ReturnType<typeof withProjects> {
  return withProjects({ modules: ['exporter'], exporterVariant: variant });
}

async function openExporter(root: HTMLElement): Promise<void> {
  await openProjectModule(root, EXPORTER_PROJECT, 'exporter');
  await waitFor(root, '[data-testid="exporter-root"]');
}

async function openTimeline(root: HTMLElement): Promise<void> {
  await openExporter(root);
  await waitFor(root, '[data-testid="exporter-clip"]');
}

function pressClip(root: HTMLElement, clipId: string): void {
  const clip = root.querySelector(`[data-testid="exporter-clip"][data-clip-id="${clipId}"]`);
  clip?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
  clip?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }));
}

export const Default: Story = {
  ...exporterScreen(),
  play: async ({ canvasElement }) => {
    await openTimeline(canvasElement);
  },
};

export const ClipSelected: Story = {
  ...exporterScreen(),
  play: async ({ canvasElement }) => {
    await openTimeline(canvasElement);
    pressClip(canvasElement, 'c9');
    await waitFor(canvasElement, '[data-testid="exporter-inspector-clip"]');
  },
};

export const TitleSelected: Story = {
  ...exporterScreen(),
  play: async ({ canvasElement }) => {
    await openTimeline(canvasElement);
    pressClip(canvasElement, 'c12');
    await waitFor(canvasElement, '[data-testid="exporter-inspector-text"]');
  },
};

export const OverlayImage: Story = {
  ...exporterScreen('overlay'),
  play: async ({ canvasElement }) => {
    await openTimeline(canvasElement);
    pressClip(canvasElement, 'c22');
    await waitFor(canvasElement, '[data-testid="exporter-inspector-transform"]');
    await click(canvasElement, '[data-testid="exporter-inspector-start"]');
    await waitFor(canvasElement, '[data-testid="exporter-monitor-box"]');
  },
};

export const ManyTracks: Story = {
  ...exporterScreen('manyTracks'),
  play: async ({ canvasElement }) => {
    await openTimeline(canvasElement);
    await waitFor(canvasElement, '[data-testid="exporter-track-head"][data-track-id="a4"]');
  },
};

export const LibraryTab: Story = {
  ...exporterScreen(),
  play: async ({ canvasElement }) => {
    await openTimeline(canvasElement);
    await click(canvasElement, '[data-testid="tab-library"]');
  },
};

export const Playing: Story = {
  ...exporterScreen(),
  play: async ({ canvasElement }) => {
    await openTimeline(canvasElement);
    await click(canvasElement, '[data-testid="exporter-play"]');
  },
};

export const ExportDialog: Story = {
  ...exporterScreen(),
  play: async ({ canvasElement }) => {
    await openTimeline(canvasElement);
    await click(canvasElement, '[data-testid="exporter-export-btn"]');
    await waitFor(canvasElement, '[data-testid="exporter-export-modal"]');
  },
};

export const AssembleDialog: Story = {
  ...exporterScreen(),
  play: async ({ canvasElement }) => {
    await openTimeline(canvasElement);
    await click(canvasElement, '[data-testid="exporter-bar-assemble-btn"]');
    await waitFor(canvasElement, '[data-testid="exporter-assemble-modal"]');
    await waitFor(canvasElement, '[data-testid="exporter-assemble-warning"]');
  },
};

export const SpectrumDialog: Story = {
  ...exporterScreen(),
  play: async ({ canvasElement }) => {
    await openTimeline(canvasElement);
    await click(canvasElement, '[data-testid="titlebar-menu-edit"]');
    await click(canvasElement, '[data-testid="titlebar-edit-audio-spectrum"]');
    await waitFor(canvasElement, '[data-testid="exporter-spectrum-modal"]');
  },
};

export const Rendering: Story = {
  ...exporterScreen('rendering'),
  play: async ({ canvasElement }) => {
    await openTimeline(canvasElement);
    await click(canvasElement, '[data-testid="exporter-renders-btn"]');
    await waitFor(canvasElement, '[data-testid="exporter-renders-list"]');
  },
};

export const Empty: Story = {
  ...exporterScreen('empty'),
  play: async ({ canvasElement }) => {
    await openExporter(canvasElement);
    await waitFor(canvasElement, '[data-testid="exporter-empty"]');
  },
};

async function openEpisodes(root: HTMLElement): Promise<void> {
  await openTimeline(root);
  await click(root, '[data-testid="tab-sequences"]');
  await waitFor(root, '[data-testid="exporter-sequence-ep0001"]');
}

async function pickScope(root: HTMLElement, position: number): Promise<void> {
  await click(root, `[data-testid="exporter-export-scope"] button:nth-child(${position})`);
}

export const Episodes: Story = {
  ...exporterScreen('episodes'),
  play: async ({ canvasElement }) => {
    await openEpisodes(canvasElement);
  },
};

export const EpisodeEmpty: Story = {
  ...exporterScreen('episodes'),
  play: async ({ canvasElement }) => {
    await openEpisodes(canvasElement);
    await click(canvasElement, '[data-testid="exporter-sequence-ep0004"]');
    await waitFor(canvasElement, '[data-testid="exporter-empty"]');
  },
};

export const EpisodesAssemble: Story = {
  ...exporterScreen('episodes'),
  play: async ({ canvasElement }) => {
    await openEpisodes(canvasElement);
    await click(canvasElement, '[data-testid="exporter-bar-assemble-btn"]');
    await waitFor(canvasElement, '[data-testid="exporter-assemble-row"]');
  },
};

export const EpisodesAssembleMissing: Story = {
  ...exporterScreen('episodes'),
  play: async ({ canvasElement }) => {
    await openEpisodes(canvasElement);
    await click(canvasElement, '[data-testid="exporter-bar-assemble-btn"]');
    await click(canvasElement, '[data-testid="exporter-assemble-episode"][data-episode-no="4"]');
    await click(canvasElement, '[data-testid="exporter-assemble-target"][data-target="missing"]');
  },
};

export const EpisodesAssembleManual: Story = {
  ...exporterScreen('episodes'),
  play: async ({ canvasElement }) => {
    await openEpisodes(canvasElement);
    await click(canvasElement, '[data-testid="exporter-bar-assemble-btn"]');
    await click(canvasElement, '[data-testid="exporter-episodes-mode"] button:nth-child(3)');
    await click(
      canvasElement,
      '[data-testid="exporter-assemble-row"][data-unit-id="u4"] [data-testid="exporter-episodes-break"]',
    );
    await waitFor(canvasElement, '[data-testid="exporter-assemble-unsaved"]');
  },
};

export const EpisodesExport: Story = {
  ...exporterScreen('episodes'),
  play: async ({ canvasElement }) => {
    await openEpisodes(canvasElement);
    await click(canvasElement, '[data-testid="exporter-export-btn"]');
    await waitFor(canvasElement, '[data-testid="exporter-export-modal"]');
    await pickScope(canvasElement, 3);
  },
};

export const EpisodesExportPick: Story = {
  ...exporterScreen('episodes'),
  play: async ({ canvasElement }) => {
    await openEpisodes(canvasElement);
    await click(canvasElement, '[data-testid="exporter-export-btn"]');
    await waitFor(canvasElement, '[data-testid="exporter-export-modal"]');
    await pickScope(canvasElement, 2);
    await click(canvasElement, '[data-episode-id="ep0001"] input');
    await click(canvasElement, '[data-episode-id="ep0003"] input');
  },
};
