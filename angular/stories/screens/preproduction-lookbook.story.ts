import { MainPage } from '@pages/main/main.page';
import type { Meta, StoryObj } from '@storybook/angular-vite';

import { waitFor } from './novel-screen.helpers';
import { withProjects } from './project-management.mocks';
import { openProjectModule } from './project-screen.helpers';

const LOOKBOOK_PROJECT = 3;

const meta: Meta<MainPage> = {
  title: 'Screens/Preproduction/Lookbook',
  component: MainPage,
  parameters: { layout: 'fullscreen' },
};

export default meta;

type Story = StoryObj<MainPage>;

export const Default: Story = {
  ...withProjects({ modules: ['scripting', 'lookbook'] }),
  play: async ({ canvasElement }) => {
    await openProjectModule(canvasElement, LOOKBOOK_PROJECT, 'lookbook');
    await waitFor(canvasElement, '[data-testid="lookbook-board-panel"]');
  },
};
