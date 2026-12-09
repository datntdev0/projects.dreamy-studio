import { MainPage } from '@pages/main/main.page';
import type { Meta, StoryObj } from '@storybook/angular-vite';

import { click, waitFor } from './novel-screen.helpers';
import { withWorkflows, WorkflowScenario } from './workflow.mocks';

async function openWorkflows(root: HTMLElement): Promise<void> {
  await click(root, '[data-testid="railbar-workflows"]');
  await waitFor(root, '[data-testid="workflow-board"]');
}

async function showGallery(root: HTMLElement): Promise<void> {
  await openWorkflows(root);
  await waitFor(root, '[data-testid="workflow-board-gallery-card"]');
}

async function showCompose(root: HTMLElement): Promise<void> {
  await showGallery(root);
  await click(root, '[data-card="audiobook"] [data-testid="workflow-board-gallery-start"]');
  await waitFor(root, '[data-testid="workflow-board-compose-plan-run"] b');
}

async function showRun(root: HTMLElement, runId: number): Promise<void> {
  await openWorkflows(root);
  await click(root, `[data-testid="workflow-board-runs-item"][data-run-id="${runId}"]`);
  await waitFor(root, '[data-testid="workflow-board-matrix-cell"]');
}

async function showCell(root: HTMLElement): Promise<void> {
  await showRun(root, 101);
  const row = '[data-testid="workflow-board-matrix-row"][data-chapter-seq="3"]';
  await waitFor(root, row);
  const cells = root.querySelectorAll<HTMLElement>('[data-testid="workflow-board-matrix-cell"]');
  cells[7 * 2 + 4].click();
  await waitFor(root, '[data-testid="workflow-board-cell-attempts"]');
}

function screen(
  scenario: WorkflowScenario,
  play: (root: HTMLElement) => Promise<void>,
): StoryObj<MainPage> {
  return {
    ...withWorkflows(scenario),
    play: async ({ canvasElement }) => play(canvasElement),
  };
}

const meta: Meta<MainPage> = {
  title: 'Screens/Workflows',
  component: MainPage,
  parameters: { layout: 'fullscreen' },
};

export default meta;

type Story = StoryObj<MainPage>;

export const Gallery: Story = screen({}, showGallery);

export const Compose: Story = screen({}, showCompose);

export const NeedsReview: Story = screen({}, (root) => showRun(root, 101));

export const VerifyRetry: Story = screen({}, showCell);

export const Running: Story = screen({}, (root) => showRun(root, 102));

export const Failed: Story = screen({}, (root) => showRun(root, 103));

export const Completed: Story = screen({}, (root) => showRun(root, 104));

export const Empty: Story = screen({ empty: true }, showGallery);
