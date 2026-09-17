import { MainPage } from '@pages/main/main.page';
import type { Meta, StoryObj } from '@storybook/angular-vite';

import { waitFor } from './novel-screen.helpers';
import { withProjects } from './project-management.mocks';
import { HARROWMERE_PROJECT, openProjectModule } from './project-screen.helpers';

const PLACEHOLDER_PROJECT = 4;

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

export const Placeholders: Story = {
  ...withProjects({ modules: ['scripting'] }),
  play: async ({ canvasElement }) => {
    await openProjectModule(canvasElement, PLACEHOLDER_PROJECT, 'scripting');
    await waitFor(canvasElement, '[data-testid="sc-root"]');
  },
};
