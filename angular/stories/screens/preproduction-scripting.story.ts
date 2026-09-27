import { MainPage } from '@pages/main/main.page';
import type { Meta, StoryObj } from '@storybook/angular-vite';

import { click, waitFor } from './novel-screen.helpers';
import { withProjects } from './project-management.mocks';
import { HARROWMERE_PROJECT, openProjectModule } from './project-screen.helpers';
import { EMPTY_CHAPTER } from './scripting.fixtures';

const FILM_PROJECT = 3;

const STORYBOOK_PROJECT = 7;

const meta: Meta<MainPage> = {
  title: 'Screens/Preproduction/Scripting',
  component: MainPage,
  parameters: { layout: 'fullscreen' },
};

export default meta;

type Story = StoryObj<MainPage>;

export const Default: Story = {
  ...withProjects({ modules: ['scripting'] }),
  play: async ({ canvasElement }) => {
    await openProjectModule(canvasElement, HARROWMERE_PROJECT, 'scripting');
    await waitFor(canvasElement, '[data-testid="sc-root"]');
  },
};

export const EmptyChapter: Story = {
  ...withProjects({ modules: ['scripting'] }),
  play: async ({ canvasElement }) => {
    await openProjectModule(canvasElement, HARROWMERE_PROJECT, 'scripting');
    await click(canvasElement, `[data-testid="sc-unit-ch-${EMPTY_CHAPTER}"]`);
    await waitFor(canvasElement, '[data-testid="scripting-empty-root"]');
  },
};

export const FilmScreenplay: Story = {
  ...withProjects({ modules: ['scripting'] }),
  play: async ({ canvasElement }) => {
    await openProjectModule(canvasElement, FILM_PROJECT, 'scripting');
    await waitFor(canvasElement, '[data-testid="sc-root"]');
  },
};

export const StorybookScreenplay: Story = {
  ...withProjects({ modules: ['scripting'] }),
  play: async ({ canvasElement }) => {
    await openProjectModule(canvasElement, STORYBOOK_PROJECT, 'scripting');
    await waitFor(canvasElement, '[data-testid="sc-root"]');
  },
};
