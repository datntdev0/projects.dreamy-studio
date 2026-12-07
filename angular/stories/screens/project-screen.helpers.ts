import { ProjectModuleId } from '@services/models/project.models';

import { click, waitFor } from './novel-screen.helpers';

export const HARROWMERE_PROJECT = 1;

export function projectSelector(projectId: number): string {
  return `[data-testid="project-explorer-project"][data-project-id="${projectId}"]`;
}

export async function openProjects(root: HTMLElement): Promise<void> {
  if (!root.querySelector('[data-testid="explorer-projects-host"]')) {
    await click(root, '[data-testid="railbar-item"][data-rail="projects"]');
  }
  await waitFor(root, '[data-testid="explorer-projects-host"]');
}

export async function expandProject(root: HTMLElement, projectId: number): Promise<void> {
  const project = projectSelector(projectId);
  await openProjects(root);
  await waitFor(root, project);
  await click(root, `${project} [data-testid="project-explorer-expand"]`);
  await waitFor(root, `${project} [data-testid="project-modules-row"]`);
}

export async function openProjectDashboard(root: HTMLElement, projectId: number): Promise<void> {
  await openProjects(root);
  const row = await waitFor<HTMLElement>(
    root,
    `${projectSelector(projectId)} [data-testid="project-explorer-project-row"]`,
  );
  row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  await waitFor(root, '[data-testid="project-overview-root"]');
}

export async function openProjectModule(
  root: HTMLElement,
  projectId: number,
  module: ProjectModuleId,
): Promise<void> {
  await expandProject(root, projectId);
  await click(
    root,
    `${projectSelector(projectId)} [data-testid="project-modules-row"][data-module-id="${module}"]`,
  );
}
