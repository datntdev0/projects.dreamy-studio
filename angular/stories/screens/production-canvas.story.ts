import { MainPage } from '@pages/main/main.page';
import type { Meta, StoryObj } from '@storybook/angular-vite';

import { click, waitFor } from './novel-screen.helpers';
import { withProjects } from './project-management.mocks';
import { openProjectModule } from './project-screen.helpers';

const FILM_PROJECT = 3;

const meta: Meta<MainPage> = {
  title: 'Screens/Production/Canvas',
  component: MainPage,
  parameters: { layout: 'fullscreen' },
};

export default meta;

type Story = StoryObj<MainPage>;

async function openCanvas(canvasElement: HTMLElement): Promise<void> {
  await openProjectModule(canvasElement, FILM_PROJECT, 'canvas');
  await waitFor(canvasElement, '[data-testid="cv-root"]');
}

export const Default: Story = {
  ...withProjects({ modules: ['canvas'] }),
  play: async ({ canvasElement }) => {
    await openCanvas(canvasElement);
  },
};

export const Running: Story = {
  ...withProjects({ modules: ['canvas'] }),
  play: async ({ canvasElement }) => {
    await openCanvas(canvasElement);
    await click(canvasElement, '[data-testid="cv-run"]');
  },
};

export const MissingInput: Story = {
  ...withProjects({ modules: ['canvas'], canvasVariant: 'missing-input' }),
  play: async ({ canvasElement }) => {
    await openCanvas(canvasElement);
    await click(canvasElement, '[data-testid="cv-run"]');
  },
};
