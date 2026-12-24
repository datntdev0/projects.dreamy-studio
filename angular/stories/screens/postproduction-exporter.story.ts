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

async function openSequences(root: HTMLElement): Promise<void> {
  await click(root, '[data-testid="exporter-bar-sequences-btn"]');
  await waitFor(root, '[data-testid="exporter-sequences-chapter"]');
}

export const SequencesDialog: Story = {
  ...exporterScreen(),
  play: async ({ canvasElement }) => {
    await openTimeline(canvasElement);
    await openSequences(canvasElement);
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

export const EpisodesSequences: Story = {
  ...exporterScreen('episodes'),
  play: async ({ canvasElement }) => {
    await openEpisodes(canvasElement);
    await openSequences(canvasElement);
  },
};

export const EpisodesSequencesBatch: Story = {
  ...exporterScreen('episodes'),
  play: async ({ canvasElement }) => {
    await openEpisodes(canvasElement);
    await openSequences(canvasElement);
    await click(canvasElement, '[data-testid="exporter-sequences-assemble"]');
  },
};

export const EpisodesSequencesBuilding: Story = {
  ...exporterScreen('episodes'),
  play: async ({ canvasElement }) => {
    await openEpisodes(canvasElement);
    await openSequences(canvasElement);
    await click(canvasElement, '[data-testid="exporter-sequences-submit"]');
    await waitFor(canvasElement, '[data-testid="exporter-sequences-progress-bar"]');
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
