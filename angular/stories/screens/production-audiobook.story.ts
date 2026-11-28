import { MainPage } from '@pages/main/main.page';
import type { Meta, StoryObj } from '@storybook/angular-vite';

import { waitFor } from './novel-screen.helpers';
import { withProjects } from './project-management.mocks';
import { HARROWMERE_PROJECT, openProjectModule } from './project-screen.helpers';

const TRIAL_PROJECT = 4;

const meta: Meta<MainPage> = {
  title: 'Screens/Production/Audiobook',
  component: MainPage,
  parameters: { layout: 'fullscreen' },
};

export default meta;

type Story = StoryObj<MainPage>;

export const Default: Story = {
  ...withProjects({ modules: ['audiobook'] }),
  play: async ({ canvasElement }) => {
    await openProjectModule(canvasElement, HARROWMERE_PROJECT, 'audiobook');
    await waitFor(canvasElement, '[data-testid="ab-root"]');
  },
};

export const InProgress: Story = {
  ...withProjects({ modules: ['audiobook'] }),
  play: async ({ canvasElement }) => {
    await openProjectModule(canvasElement, TRIAL_PROJECT, 'audiobook');
    await waitFor(canvasElement, '[data-testid="ab-root"]');
  },
};
