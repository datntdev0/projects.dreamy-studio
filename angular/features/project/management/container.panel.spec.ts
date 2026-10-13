import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TabsService } from '@layout/tabs.service';
import { DialogHost } from '@shared/dialogs/dialog-host.component';
import { beforeEach, describe, expect, it } from 'vitest';

import { all, eventually, find, flush, press, text, type } from '../../../testing/dom';
import { ALPHA_PROJECT_ID, BETA_PROJECT_ID } from '../../../testing/project-fixtures';
import { GAMMA_PROJECT_ID } from '../../../testing/project-fixtures';
import { createProjectWorld, enterProjects, ProjectWorld } from '../../../testing/project-fixtures';
import { ProjectDialogsService } from '../project.dialogs.service';
import { ProjectManagementPanel } from './container.panel';
import { ProjectManagementExplorer } from './explorer.component';

interface Screen {
  confirm: ComponentFixture<DialogHost>;
  explorer: ComponentFixture<ProjectManagementExplorer>;
  panel: ComponentFixture<ProjectManagementPanel>;
}

async function mount(): Promise<Screen> {
  const panel = TestBed.createComponent(ProjectManagementPanel);
  const explorer = TestBed.createComponent(ProjectManagementExplorer);
  const confirm = TestBed.createComponent(DialogHost);
  await enterProjects([panel, explorer, confirm]);
  return { confirm, explorer, panel };
}

async function mountLoaded(rows: number): Promise<Screen> {
  const screen = await mount();
  await eventually(screen.panel, () => expect(cards(screen)).toHaveLength(rows));
  return screen;
}

function cardOf(screen: Screen, id: number): HTMLElement {
  const card = all(screen.panel, 'project-list-card').find(
    (element) => element.getAttribute('data-project-id') === String(id),
  );
  if (!card) {
    throw new Error(`no card for project ${id}`);
  }
  return card;
}

function cards(screen: Screen): string[] {
  return all(screen.panel, 'project-list-card').map((card) => card.getAttribute('title') ?? '');
}

async function clickCard(screen: Screen, id: number): Promise<void> {
  cardOf(screen, id).click();
  await flush(screen.panel);
}

async function pressDelete(screen: Screen): Promise<void> {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
  await flush(screen.panel);
  await flush(screen.confirm);
}

function isSelected(screen: Screen, id: number): boolean {
  return cardOf(screen, id).classList.contains('is-selected');
}

describe('ProjectManagementPanel', () => {
  let world: ProjectWorld;

  beforeEach(() => {
    localStorage.clear();
    world = createProjectWorld();
  });

  it('lists active projects first, newest update on top', async () => {
    const screen = await mountLoaded(3);

    expect(cards(screen)).toEqual(['Alpha Audiobook', 'Gamma Tale', 'Beta Story']);
    expect(text(screen.panel, 'project-list-count')).toBe('3 projects');
    expect(cardOf(screen, BETA_PROJECT_ID).classList.contains('is-archived')).toBe(true);
    expect(find(screen.panel, 'project-list-empty-none')).toBeNull();
  });

  it('invites to create the first project in an empty workspace', async () => {
    world.projects.rows.length = 0;
    const screen = await mount();

    await eventually(screen.panel, () =>
      expect(find(screen.panel, 'project-list-empty-none')).not.toBeNull(),
    );
    expect(text(screen.explorer, 'project-explorer-empty')).toBe(
      world.language.translate('project.explorer.empty'),
    );

    await press(screen.panel, 'project-list-empty-create');

    expect(TestBed.inject(ProjectDialogsService).createOpen()).toBe(true);
  });

  it('narrows the list by name or description and offers a way back', async () => {
    const screen = await mountLoaded(3);

    await type(screen.panel, 'project-list-search', ' GAMMA ');
    expect(cards(screen)).toEqual(['Gamma Tale']);
    expect(text(screen.panel, 'project-list-count')).toBe('1 project');

    await type(screen.panel, 'project-list-search', 'beta story description');
    expect(cards(screen)).toEqual(['Beta Story']);

    await type(screen.panel, 'project-list-search', 'nothing like it');
    expect(find(screen.panel, 'project-list-empty-nomatch')).not.toBeNull();
    expect(find(screen.panel, 'project-list-empty-none')).toBeNull();

    await press(screen.panel, 'project-list-empty-clear');
    expect(cards(screen)).toHaveLength(3);
    expect((find(screen.panel, 'project-list-search') as HTMLInputElement).value).toBe('');
  });

  it('filters by status from the explorer and clears the chips', async () => {
    const screen = await mountLoaded(3);
    const archived = all(screen.explorer, 'project-explorer-status')[1];

    archived.click();
    await flush(screen.explorer);
    await flush(screen.panel);

    expect(cards(screen)).toEqual(['Beta Story']);
    expect(text(screen.panel, 'project-list-chips')).toContain(
      world.language.translate('project.status.archived'),
    );

    await press(screen.panel, 'project-list-clear-filters');

    expect(cards(screen)).toHaveLength(3);
    expect(find(screen.panel, 'project-list-chips')).toBeNull();
    expect(find(screen.explorer, 'project-explorer-clear')).toBeNull();
  });

  it('selects a card on click and unselects it on the next click', async () => {
    const screen = await mountLoaded(3);

    await clickCard(screen, GAMMA_PROJECT_ID);
    expect(isSelected(screen, GAMMA_PROJECT_ID)).toBe(true);

    await clickCard(screen, ALPHA_PROJECT_ID);
    expect(isSelected(screen, GAMMA_PROJECT_ID)).toBe(false);
    expect(isSelected(screen, ALPHA_PROJECT_ID)).toBe(true);

    await clickCard(screen, ALPHA_PROJECT_ID);
    expect(isSelected(screen, ALPHA_PROJECT_ID)).toBe(false);
  });

  it('opens the project in a tab on double click and on Enter', async () => {
    const screen = await mountLoaded(3);
    const tabs = TestBed.inject(TabsService);

    cardOf(screen, GAMMA_PROJECT_ID).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await eventually(screen.panel, () => expect(tabs.isActive('project:3')).toBe(true));
    expect(world.ipc.lastArgs('project_open')).toEqual({ id: GAMMA_PROJECT_ID });
    expect(tabs.tabs().some((tab) => tab.id === 'project:3')).toBe(true);

    cardOf(screen, ALPHA_PROJECT_ID).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    await eventually(screen.panel, () => expect(tabs.isActive('project:1')).toBe(true));
    expect(world.ipc.called('project_open')).toBe(2);
  });

  it('switches between the grid and the list view and remembers it', async () => {
    const screen = await mountLoaded(3);

    await press(screen.panel, 'project-list-view-list');

    expect(find(screen.panel, 'project-list-grid')).toBeNull();
    expect(find(screen.panel, 'project-list-table')).not.toBeNull();
    expect(localStorage.getItem('ds.pj.view')).toBe('"list"');

    await press(screen.panel, 'project-list-view-grid');

    expect(find(screen.panel, 'project-list-grid')).not.toBeNull();
    expect(localStorage.getItem('ds.pj.view')).toBe('"grid"');
  });

  it('deletes the selected project after the user acknowledges', async () => {
    const screen = await mountLoaded(3);
    const tabs = TestBed.inject(TabsService);
    tabs.openProject(GAMMA_PROJECT_ID, 'Gamma Tale');
    await clickCard(screen, GAMMA_PROJECT_ID);

    await pressDelete(screen);
    expect(text(screen.confirm, 'dialog-host-name')).toBe('Gamma Tale');
    expect(text(screen.confirm, 'dialog-host-warning')).toBe(
      world.language.translate('project.delete.warning'),
    );
    await press(screen.confirm, 'dialog-host-cancel');
    expect(world.ipc.called('project_delete')).toBe(0);

    await pressDelete(screen);
    await press(screen.confirm, 'dialog-host-acknowledge');
    await press(screen.confirm, 'dialog-host-accept');

    await eventually(screen.panel, () =>
      expect(cards(screen)).toEqual(['Alpha Audiobook', 'Beta Story']),
    );
    expect(world.ipc.lastArgs('project_delete')).toEqual({ ids: [GAMMA_PROJECT_ID] });
    expect(tabs.tabs().some((tab) => tab.id === 'project:3')).toBe(false);
    expect(world.toasts.items().at(-1)?.message).toBe(
      world.language.translate('project.delete.toast.one', { name: 'Gamma Tale' }),
    );
    expect(text(screen.panel, 'project-list-count')).toBe('2 projects');
  });

  it('ignores the Delete key while nothing is selected', async () => {
    const screen = await mountLoaded(3);

    await pressDelete(screen);

    expect(find(screen.confirm, 'dialog-host-panel')).toBeNull();
    expect(world.ipc.called('project_delete')).toBe(0);
  });

  it('shows the failure when the projects cannot be loaded', async () => {
    world.ipc.fail('project_list', { code: 'io', detail: 'disk unavailable' });
    const screen = await mount();

    await eventually(screen.panel, () =>
      expect(find(screen.panel, 'project-list-error')).not.toBeNull(),
    );
    expect(text(screen.panel, 'project-list-error')).toBe(
      world.language.translate('common.errorGeneric', { detail: 'disk unavailable' }),
    );
    expect(cards(screen)).toEqual([]);
  });
});
