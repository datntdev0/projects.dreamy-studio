import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TabsService } from '@layout/tabs.service';
import { ProjectCatalogService } from '@services/project-catalog.service';
import { ProjectContextService } from '@services/project-context.service';
import { beforeEach, describe, expect, it } from 'vitest';

import { all, eventually, find, flush, pick, press, text, type } from '../../../testing/dom';
import { NO_TRANSLATION, NOVEL_ID, VI_TRANSLATION } from '../../../testing/novel-fixtures';
import { DEFAULT_STYLE_ID, NEW_PROJECT_ID } from '../../../testing/project-fixtures';
import { OTHER_STYLE_ID } from '../../../testing/project-fixtures';
import { createProjectWorld, enterProjects, ProjectWorld } from '../../../testing/project-fixtures';
import { lastToast } from '../../../testing/toasts';
import { ProjectDialogsService } from '../project.dialogs.service';
import { ProjectCreateDialog } from './create.dialog';

const NAME_INPUT = 'project-create-name-input';
const NOVEL_SELECT = 'project-create-novel-select';
const SUBMIT = 'project-create-submit';
const VERSION_SELECT = 'project-create-version-select';

async function mount(): Promise<ComponentFixture<ProjectCreateDialog>> {
  const dialog = TestBed.createComponent(ProjectCreateDialog);
  await enterProjects([dialog]);
  await eventually(dialog, () =>
    expect(TestBed.inject(ProjectCatalogService).catalog().templates).toHaveLength(3),
  );
  return dialog;
}

async function openDialog(): Promise<ComponentFixture<ProjectCreateDialog>> {
  const dialog = await mount();
  await reopen(dialog);
  return dialog;
}

async function reopen(dialog: ComponentFixture<ProjectCreateDialog>): Promise<void> {
  TestBed.inject(ProjectDialogsService).openCreate();
  await flush(dialog);
  await eventually(dialog, () =>
    expect(find(dialog, 'project-create-dialog-panel')).not.toBeNull(),
  );
}

function optionValues(dialog: ComponentFixture<ProjectCreateDialog>, testId: string): string[] {
  const options = find(dialog, testId)?.querySelectorAll('[data-testid="picker-option"]') ?? [];
  return Array.from(options).map((option) => option.getAttribute('data-value') ?? '');
}

describe('ProjectCreateDialog', () => {
  let world: ProjectWorld;

  beforeEach(() => {
    world = createProjectWorld();
  });

  it('offers only the enabled template and marks the others as coming soon', async () => {
    const dialog = await openDialog();
    const filmseries = find(dialog, 'project-create-template-filmseries');
    const audiobook = find(dialog, 'project-create-template-audiobook');

    expect(audiobook?.classList.contains('is-on')).toBe(true);
    expect(all(dialog, 'project-create-template-soon')).toHaveLength(2);
    const radio = filmseries?.querySelector('input') as HTMLInputElement;
    expect(radio.disabled).toBe(true);

    radio.dispatchEvent(new Event('change', { bubbles: true }));
    await flush(dialog);

    expect(audiobook?.classList.contains('is-on')).toBe(true);
    expect(filmseries?.classList.contains('is-on')).toBe(false);
  });

  it('refuses a blank name and a missing novel before calling the backend', async () => {
    const dialog = await openDialog();

    await type(dialog, NAME_INPUT, '   ');
    await press(dialog, SUBMIT);

    expect(text(dialog, 'project-create-name-error')).toBe(
      world.language.translate('project.error.empty'),
    );
    expect(text(dialog, 'project-create-novel-error')).toBe(
      world.language.translate('project.create.novelRequired'),
    );
    expect(world.ipc.called('project_create')).toBe(0);
    expect(find(dialog, 'project-create-dialog-panel')).not.toBeNull();

    await type(dialog, NAME_INPUT, 'My Book');
    expect(find(dialog, 'project-create-name-error')).toBeNull();
  });

  it('creates the project from the original text and selects it', async () => {
    const dialog = await openDialog();
    const tabs = TestBed.inject(TabsService);

    await type(dialog, NAME_INPUT, '  My Book ');
    await pick(dialog, NOVEL_SELECT, String(NOVEL_ID));
    await press(dialog, SUBMIT);

    await eventually(dialog, () => expect(find(dialog, 'project-create-dialog-panel')).toBeNull());
    expect(world.ipc.argsOf('project_create')).toEqual([
      {
        input: {
          name: 'My Book',
          template: 'audiobook',
          description: '',
          artStyle: DEFAULT_STYLE_ID,
          novelId: NOVEL_ID,
          srcKind: 'original',
          srcLang: null,
        },
      },
    ]);
    expect(TestBed.inject(ProjectContextService).selectedId()).toBe(NEW_PROJECT_ID);
    expect(tabs.isActive('projects')).toBe(true);
    expect(lastToast(world.toasts)?.message).toBe(
      world.language.translate('project.create.toast', { name: 'My Book' }),
    );
  });

  it('lists the translated versions of the novel and sends the chosen one', async () => {
    world.ipc.on('novel_translation_get', (args) =>
      args?.['target'] === 'VI' ? VI_TRANSLATION : NO_TRANSLATION,
    );
    const dialog = await openDialog();

    await pick(dialog, NOVEL_SELECT, String(NOVEL_ID));
    await eventually(dialog, () =>
      expect(optionValues(dialog, VERSION_SELECT)).toEqual(['original', 'VI']),
    );
    await pick(dialog, VERSION_SELECT, 'VI');
    await type(dialog, NAME_INPUT, 'Vietnamese Book');
    await press(dialog, SUBMIT);

    await eventually(dialog, () => expect(find(dialog, 'project-create-dialog-panel')).toBeNull());
    expect(world.ipc.lastArgs('project_create')).toMatchObject({
      input: { novelId: NOVEL_ID, srcKind: 'translation', srcLang: 'VI' },
    });
  });

  it('sends the art style picked for the project', async () => {
    const dialog = await openDialog();

    await type(dialog, NAME_INPUT, 'Styled');
    await pick(dialog, NOVEL_SELECT, String(NOVEL_ID));
    await pick(dialog, 'project-create-artstyle-select', OTHER_STYLE_ID);
    await press(dialog, SUBMIT);

    await eventually(dialog, () => expect(world.ipc.called('project_create')).toBe(1));
    expect(world.ipc.lastArgs('project_create')).toMatchObject({
      input: { artStyle: OTHER_STYLE_ID },
    });
  });

  it('keeps the dialog open and asks to choose again when the novel is gone', async () => {
    world.ipc.fail('project_create', { code: 'novel_not_found', detail: 'novel 1 does not exist' });
    const dialog = await openDialog();

    await type(dialog, NAME_INPUT, 'My Book');
    await pick(dialog, NOVEL_SELECT, String(NOVEL_ID));
    await press(dialog, SUBMIT);

    await eventually(dialog, () => expect(find(dialog, 'project-create-error')).not.toBeNull());
    expect(text(dialog, 'project-create-error')).toBe(
      world.language.translate('project.create.novelMissing'),
    );
    expect(find(dialog, 'project-create-dialog-panel')).not.toBeNull();
    expect(world.projects.rows).toHaveLength(3);
  });

  it('shows the detail of any other backend failure', async () => {
    world.ipc.fail('project_create', { code: 'io', detail: 'disk full' });
    const dialog = await openDialog();

    await type(dialog, NAME_INPUT, 'My Book');
    await pick(dialog, NOVEL_SELECT, String(NOVEL_ID));
    await press(dialog, SUBMIT);

    await eventually(dialog, () =>
      expect(text(dialog, 'project-create-error')).toBe(
        world.language.translate('common.errorGeneric', { detail: 'disk full' }),
      ),
    );
    expect(lastToast(world.toasts)).toBeUndefined();
  });

  it('closes on cancel and starts empty the next time', async () => {
    const dialog = await openDialog();
    await type(dialog, NAME_INPUT, 'Draft');

    await press(dialog, 'project-create-cancel');

    expect(find(dialog, 'project-create-dialog-panel')).toBeNull();
    expect(world.ipc.called('project_create')).toBe(0);

    await reopen(dialog);

    expect((find(dialog, NAME_INPUT) as HTMLInputElement).value).toBe('');
  });
});
