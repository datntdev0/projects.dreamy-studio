import { MainPage } from '@pages/main/main.page';
import type { Meta, StoryObj } from '@storybook/angular-vite';

import { CHARACTER_PROJECT } from './character.fixtures';
import { waitFor } from './novel-screen.helpers';
import { withProjects } from './project-management.mocks';
import { openProjectModule } from './project-screen.helpers';

const meta: Meta<MainPage> = {
  title: 'Screens/Preproduction/Characters',
  component: MainPage,
  parameters: { layout: 'fullscreen' },
};

export default meta;

type Story = StoryObj<MainPage>;

export const Default: Story = {
  ...withProjects({ modules: ['character', 'scripting'] }),
  play: async ({ canvasElement }) => {
    await openProjectModule(canvasElement, CHARACTER_PROJECT, 'character');
    await waitFor(canvasElement, '[data-testid="cr-root"]');
  },
};
