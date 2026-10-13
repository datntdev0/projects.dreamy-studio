import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TabsService } from '@layout/tabs.service';
import { DialogHost } from '@shared/dialogs/dialog-host.component';
import { beforeEach, describe, expect, it } from 'vitest';

import { all, commit, eventually, find, flush, pick, press } from '../../../testing/dom';
import { text, type } from '../../../testing/dom';
import { ALPHA_PROJECT_ID, BETA_PROJECT_ID } from '../../../testing/project-fixtures';
import { OTHER_STYLE_ID } from '../../../testing/project-fixtures';
import { createProjectWorld, enterProjects, ProjectWorld } from '../../../testing/project-fixtures';
import { lastToast } from '../../../testing/toasts';
import { ProjectManagementInspector } from './inspector.panel';

interface Screen {
  confirm: ComponentFixture<DialogHost>;
  panel: ComponentFixture<ProjectManagementInspector>;
}

async function mount(projectId: number, showOpen = false): Promise<Screen> {
  const panel = TestBed.createComponent(ProjectManagementInspector);
  panel.componentRef.setInput('projectId', projectId);
  panel.componentRef.setInput('showOpen', showOpen);
  const confirm = TestBed.createComponent(DialogHost);
  await enterProjects([panel, confirm]);
  return { confirm, panel };
}

async function mountLoaded(projectId: number, showOpen = false): Promise<Screen> {
  const screen = await mount(projectId, showOpen);
  await eventually(screen.panel, () =>
    expect(find(screen.panel, 'project-panel-form')).not.toBeNull(),
  );
  return screen;
}

function inputValue(screen: Screen, testId: string): string {
  return (find(screen.panel, testId) as HTMLInputElement).value;
}

describe('ProjectManagementInspector', () => {
  let world: ProjectWorld;

  beforeEach(() => {
    world = createProjectWorld();
  });

  it('describes the project, its source and its fixed modules', async () => {
    const screen = await mountLoaded(ALPHA_PROJECT_ID);

    expect(inputValue(screen, 'project-panel-name-input')).toBe('Alpha Audiobook');
    expect(inputValue(screen, 'project-panel-description-input')).toBe(
      'Alpha Audiobook description',
    );
    expect(text(screen.panel, 'project-panel-folder')).toBe('projects\\1\\');
    expect(text(screen.panel, 'project-panel-source-list')).toContain('This is the name of novel');
    expect(text(screen.panel, 'project-panel-source-list')).toContain('Original ZH');
    expect(text(screen.panel, 'project-panel-meta')).toContain('PRJ-0001');
    expect(
      all(screen.panel, 'project-panel-module').map((row) => row.getAttribute('data-module-id')),
    ).toEqual(['scripting', 'lookbook', 'audiobook', 'storybook', 'exporter']);
    expect(
      all(screen.panel, 'project-panel-module-state').map((badge) => badge.textContent?.trim()),
    ).toEqual(Array(5).fill(world.language.translate('project.module.state.idle')));
    expect(find(screen.panel, 'project-panel-artstyle-select')).not.toBeNull();
    expect(find(screen.panel, 'project-panel-open')).toBeNull();
  });

  it('says that a project without a novel has no source', async () => {
    const screen = await mountLoaded(BETA_PROJECT_ID);

    expect(text(screen.panel, 'project-panel-source-list')).toContain(
      world.language.translate('project.source.none'),
    );
  });

  it('explains when the project no longer exists', async () => {
    const screen = await mount(999);

    await eventually(screen.panel, () =>
      expect(find(screen.panel, 'project-panel-missing')).not.toBeNull(),
    );
    expect(find(screen.panel, 'project-panel-form')).toBeNull();
  });

  it('renames the project with a trimmed name and renames its tab', async () => {
    const screen = await mountLoaded(ALPHA_PROJECT_ID);
    const tabs = TestBed.inject(TabsService);
    tabs.openProject(ALPHA_PROJECT_ID, 'Alpha Audiobook');

    await type(screen.panel, 'project-panel-name-input', '  Alpha Remastered ');
    await commit(screen.panel, 'project-panel-name-input');

    expect(world.ipc.argsOf('project_update')).toEqual([
      { id: ALPHA_PROJECT_ID, patch: { name: 'Alpha Remastered' } },
    ]);
    await eventually(screen.panel, () =>
      expect(inputValue(screen, 'project-panel-name-input')).toBe('Alpha Remastered'),
    );
    expect(tabs.tabs().find((tab) => tab.id === 'project:1')?.title).toBe('Alpha Remastered');
  });

  it('saves the description and skips a value that did not change', async () => {
    const screen = await mountLoaded(ALPHA_PROJECT_ID);

    await type(screen.panel, 'project-panel-description-input', ' Chapters 1-10 ');
    await commit(screen.panel, 'project-panel-description-input');
    await type(screen.panel, 'project-panel-name-input', 'Alpha Audiobook');
    await commit(screen.panel, 'project-panel-name-input');

    expect(world.ipc.argsOf('project_update')).toEqual([
      { id: ALPHA_PROJECT_ID, patch: { description: 'Chapters 1-10' } },
    ]);
  });

  it('refuses a blank name and puts the old name back', async () => {
    const screen = await mountLoaded(ALPHA_PROJECT_ID);

    await type(screen.panel, 'project-panel-name-input', '   ');
    await commit(screen.panel, 'project-panel-name-input');

    expect(inputValue(screen, 'project-panel-name-input')).toBe('Alpha Audiobook');
    expect(world.ipc.called('project_update')).toBe(0);
    expect(lastToast(world.toasts)).toMatchObject({
      message: world.language.translate('project.error.empty'),
      tone: 'warning',
    });
  });

  it('puts the old name back and reports it when saving fails', async () => {
    world.ipc.fail('project_update', { code: 'io', detail: 'disk full' });
    const screen = await mountLoaded(ALPHA_PROJECT_ID);

    await type(screen.panel, 'project-panel-name-input', 'Alpha Remastered');
    await commit(screen.panel, 'project-panel-name-input');

    await eventually(screen.panel, () =>
      expect(inputValue(screen, 'project-panel-name-input')).toBe('Alpha Audiobook'),
    );
    expect(lastToast(world.toasts)).toMatchObject({
      message: world.language.translate('common.errorGeneric', { detail: 'disk full' }),
      tone: 'danger',
    });
  });

  it('changes the art style of the project', async () => {
    const screen = await mountLoaded(ALPHA_PROJECT_ID);

    await pick(screen.panel, 'project-panel-artstyle-select', OTHER_STYLE_ID);

    expect(world.ipc.argsOf('project_update')).toEqual([
      { id: ALPHA_PROJECT_ID, patch: { artStyle: OTHER_STYLE_ID } },
    ]);
    expect(world.projects.row(ALPHA_PROJECT_ID)?.artStyle).toBe(OTHER_STYLE_ID);
  });

  it('archives the project and restores it', async () => {
    const screen = await mountLoaded(ALPHA_PROJECT_ID);
    const archive = world.language.translate('project.action.archive');
    const restore = world.language.translate('project.action.unarchive');
    expect(text(screen.panel, 'project-panel-archive')).toBe(archive);

    await press(screen.panel, 'project-panel-archive');

    await eventually(screen.panel, () =>
      expect(text(screen.panel, 'project-panel-archive')).toBe(restore),
    );
    expect(world.ipc.lastArgs('project_archive')).toEqual({
      ids: [ALPHA_PROJECT_ID],
      archived: true,
    });

    await press(screen.panel, 'project-panel-archive');

    await eventually(screen.panel, () =>
      expect(text(screen.panel, 'project-panel-archive')).toBe(archive),
    );
    expect(world.ipc.lastArgs('project_archive')).toEqual({
      ids: [ALPHA_PROJECT_ID],
      archived: false,
    });
  });

  it('reports a failed archive and keeps the project active', async () => {
    world.ipc.fail('project_archive', { code: 'io', detail: 'locked' });
    const screen = await mountLoaded(ALPHA_PROJECT_ID);

    await press(screen.panel, 'project-panel-archive');

    await eventually(screen.panel, () => expect(lastToast(world.toasts)?.tone).toBe('danger'));
    expect(text(screen.panel, 'project-panel-archive')).toBe(
      world.language.translate('project.action.archive'),
    );
  });

  it('opens the project in its own tab when asked to', async () => {
    const screen = await mountLoaded(ALPHA_PROJECT_ID, true);
    const tabs = TestBed.inject(TabsService);

    await press(screen.panel, 'project-panel-open');

    await eventually(screen.panel, () => expect(tabs.isActive('project:1')).toBe(true));
    expect(world.ipc.lastArgs('project_open')).toEqual({ id: ALPHA_PROJECT_ID });
  });

  it('deletes the project only after the user acknowledges', async () => {
    const screen = await mountLoaded(ALPHA_PROJECT_ID);
    await press(screen.panel, 'project-panel-delete');
    await flush(screen.confirm);

    expect(text(screen.confirm, 'dialog-host-name')).toBe('Alpha Audiobook');
    expect(find(screen.confirm, 'dialog-host-accept')?.querySelector('button')?.disabled).toBe(
      true,
    );

    await press(screen.confirm, 'dialog-host-acknowledge');
    await press(screen.confirm, 'dialog-host-accept');

    await eventually(screen.panel, () =>
      expect(find(screen.panel, 'project-panel-missing')).not.toBeNull(),
    );
    expect(world.ipc.lastArgs('project_delete')).toEqual({ ids: [ALPHA_PROJECT_ID] });
    expect(world.projects.row(ALPHA_PROJECT_ID)).toBeUndefined();
  });
});
