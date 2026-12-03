import { MainPage } from '@pages/main/main.page';
import type { Meta, StoryObj } from '@storybook/angular-vite';

import { waitFor } from './novel-screen.helpers';
import { withProjects } from './project-management.mocks';
import { expandProject, HARROWMERE_PROJECT, openProjectDashboard } from './project-screen.helpers';
import { openProjects } from './project-screen.helpers';

const meta: Meta<MainPage> = {
  title: 'Screens/Project Management',
  component: MainPage,
  parameters: { layout: 'fullscreen' },
};

export default meta;

type Story = StoryObj<MainPage>;

export const Explorer: Story = {
  ...withProjects({ modules: [] }),
  play: async ({ canvasElement }) => {
    await expandProject(canvasElement, HARROWMERE_PROJECT);
  },
};

export const Dashboard: Story = {
  ...withProjects({ modules: [] }),
  play: async ({ canvasElement }) => {
    await openProjectDashboard(canvasElement, HARROWMERE_PROJECT);
  },
};

export const NoProject: Story = {
  ...withProjects({ empty: true, modules: [] }),
  play: async ({ canvasElement }) => {
    await openProjects(canvasElement);
    await waitFor(canvasElement, '[data-testid="project-explorer-empty"]');
  },
};
