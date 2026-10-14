import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PipelineSnapshot, TaskRequest } from '@services/models/pipeline.models';
import { describe, expect, it } from 'vitest';

import { eventually, find, flush, isDisabled, press, text } from '../../../../testing/dom';
import { choose } from '../../../../testing/library-fixtures';
import {
  baseVariant,
  createLookbookWorld,
  LOOKBOOK_PROJECT_ID,
} from '../../../../testing/lookbook-fixtures';
import { lookbookBook, lookbookEntry } from '../../../../testing/lookbook-fixtures';
import { lookbookVariant, lookbookVersion } from '../../../../testing/lookbook-fixtures';
import { LookbookWorld } from '../../../../testing/lookbook-fixtures';
import { enterWorkspace } from '../../../../testing/novel-fixtures';
import { pipelineTask } from '../../../../testing/pipelines';
import { scriptSnapshot } from '../../../../testing/scripting-fixtures';
import { lastToast } from '../../../../testing/toasts';
import { LookbookDialogsService } from '../lookbook.dialogs.service';
import { LookbookVisualDialog } from './visual.dialog';

const PROJECT_NAME = 'Film From Novel';

function drawn(no = 1): ReturnType<typeof lookbookVersion>[] {
  return [lookbookVersion(no)];
}

function sampleBook() {
  return lookbookBook([
    lookbookEntry('e-1', 'character', 'Lin', {
      variants: [baseVariant('v-1', { versions: drawn() }), lookbookVariant('v-2', 'Winter coat')],
    }),
    lookbookEntry('e-2', 'location', 'Old City', {
      variants: [baseVariant('v-3', { versions: drawn() })],
    }),
    lookbookEntry('e-3', 'artifact', 'Jade Sword', {
      variants: [lookbookVariant('v-5', 'Default', { versions: drawn() })],
    }),
    lookbookEntry('e-4', 'character', 'Wei', { variants: [baseVariant('v-6')] }),
  ]);
}

function runningSnapshot(args: Record<string, unknown> | undefined): PipelineSnapshot {
  const tasks = (args?.['tasks'] as TaskRequest[]).map((task, index) => ({
    ...pipelineTask('running', 0, task.chapterId),
    id: index + 1,
  }));
  return scriptSnapshot(LOOKBOOK_PROJECT_ID, 'running', tasks, { kind: 'lookbookVisual' });
}

function finishedSnapshot(status: 'completed' | 'cancelled', failed: number): PipelineSnapshot {
  const task = pipelineTask(failed > 0 ? 'failed' : 'completed', 1, 'e-1');
  return scriptSnapshot(LOOKBOOK_PROJECT_ID, status, [task], { kind: 'lookbookVisual', failed });
}

async function mount(world: LookbookWorld): Promise<ComponentFixture<LookbookVisualDialog>> {
  world.ipc.on('pipeline_start', runningSnapshot);
  await enterWorkspace();
  const dialog = TestBed.createComponent(LookbookVisualDialog);
  await flush(dialog);
  return dialog;
}

async function open(
  dialog: ComponentFixture<LookbookVisualDialog>,
  selected: number,
): Promise<void> {
  TestBed.inject(LookbookDialogsService).openVisual(LOOKBOOK_PROJECT_ID);
  await flush(dialog);
  await eventually(dialog, () =>
    expect(text(dialog, 'lookbook-visual-plan-entries')).toBe(String(selected)),
  );
}

function entryInput(
  dialog: ComponentFixture<LookbookVisualDialog>,
  entryId: string,
): HTMLInputElement {
  return find(dialog, `lookbook-visual-entry-${entryId}`)?.querySelector(
    'input',
  ) as HTMLInputElement;
}

async function toggleEntry(dialog: ComponentFixture<LookbookVisualDialog>, entryId: string) {
  entryInput(dialog, entryId).click();
  await flush(dialog);
}

async function startDrawing(dialog: ComponentFixture<LookbookVisualDialog>): Promise<void> {
  await press(dialog, 'lookbook-visual-start');
  await eventually(dialog, () => expect(find(dialog, 'lookbook-visual-panel')).toBeNull());
}

function startRequest(world: LookbookWorld): Record<string, unknown> {
  return world.ipc.lastArgs('pipeline_start') as Record<string, unknown>;
}

function requestedEntries(world: LookbookWorld): string[] {
  return (startRequest(world)['tasks'] as TaskRequest[]).map((task) => task.chapterId);
}

describe('LookbookVisualDialog', () => {
  it('stays closed until images are requested', async () => {
    const dialog = await mount(createLookbookWorld({ book: sampleBook() }));

    expect(find(dialog, 'lookbook-visual-panel')).toBeNull();
  });

  it('says so and cannot start when the lookbook has no entry', async () => {
    const world = createLookbookWorld();
    const dialog = await mount(world);

    await open(dialog, 0);

    expect(text(dialog, 'lookbook-visual-empty')).toBe(
      world.language.translate('lookbook.visual.empty'),
    );
    expect(isDisabled(dialog, 'lookbook-visual-start')).toBe(true);
    expect(text(dialog, 'lookbook-visual-source')).toContain(PROJECT_NAME);
  });

  it('groups entries by kind and ticks the ones that still miss images', async () => {
    const world = createLookbookWorld({ book: sampleBook() });
    const dialog = await mount(world);

    await open(dialog, 3);

    for (const kind of ['character', 'location', 'artifact']) {
      expect(find(dialog, `lookbook-visual-group-${kind}`)).not.toBeNull();
    }
    expect(entryInput(dialog, 'e-1').checked).toBe(true);
    expect(entryInput(dialog, 'e-2').checked).toBe(false);
    expect(entryInput(dialog, 'e-3').checked).toBe(true);
    expect(entryInput(dialog, 'e-4').checked).toBe(true);
    expect(text(dialog, 'lookbook-visual-entry-e-1')).toContain(
      world.language.translate('lookbook.visual.entryStats', { variants: 2, drawn: 1 }),
    );
    expect(text(dialog, 'lookbook-visual-plan-images')).toBe('5');
    expect(text(dialog, 'lookbook-visual-start')).toContain('(3)');
  });

  it('counts an extra image for an artifact that has no base look', async () => {
    const world = createLookbookWorld({ book: sampleBook() });
    const dialog = await mount(world);

    await open(dialog, 3);

    expect(text(dialog, 'lookbook-visual-entry-e-3')).toContain(
      world.language.translate('lookbook.visual.entryStats', { variants: 2, drawn: 1 }),
    );
    expect(entryInput(dialog, 'e-3').checked).toBe(true);
  });

  it('hides the kinds that have no entry', async () => {
    const world = createLookbookWorld({
      book: lookbookBook([
        lookbookEntry('e-4', 'character', 'Wei', { variants: [baseVariant('v-6')] }),
      ]),
    });
    const dialog = await mount(world);

    await open(dialog, 1);

    expect(find(dialog, 'lookbook-visual-group-character')).not.toBeNull();
    expect(find(dialog, 'lookbook-visual-group-location')).toBeNull();
    expect(find(dialog, 'lookbook-visual-group-artifact')).toBeNull();
  });

  it('adds and removes a whole kind with its checkbox', async () => {
    const world = createLookbookWorld({ book: sampleBook() });
    const dialog = await mount(world);
    await open(dialog, 3);

    await press(dialog, 'lookbook-visual-group-toggle-character');

    expect(text(dialog, 'lookbook-visual-plan-entries')).toBe('1');
    expect(entryInput(dialog, 'e-1').checked).toBe(false);
    expect(entryInput(dialog, 'e-4').checked).toBe(false);

    await press(dialog, 'lookbook-visual-group-toggle-character');

    expect(text(dialog, 'lookbook-visual-plan-entries')).toBe('3');
    expect(entryInput(dialog, 'e-1').checked).toBe(true);
  });

  it('cannot start once every entry is unticked', async () => {
    const world = createLookbookWorld({ book: sampleBook() });
    const dialog = await mount(world);
    await open(dialog, 3);

    for (const id of ['e-1', 'e-3', 'e-4']) {
      await toggleEntry(dialog, id);
    }

    expect(isDisabled(dialog, 'lookbook-visual-start')).toBe(true);

    await toggleEntry(dialog, 'e-2');

    expect(isDisabled(dialog, 'lookbook-visual-start')).toBe(false);
    expect(text(dialog, 'lookbook-visual-plan-images')).toBe('1');
  });

  it('starts one task per entry with the base look first', async () => {
    const world = createLookbookWorld({ book: sampleBook() });
    const dialog = await mount(world);
    await open(dialog, 3);

    await startDrawing(dialog);

    expect(startRequest(world)).toMatchObject({
      kind: 'lookbookVisual',
      projectId: LOOKBOOK_PROJECT_ID,
      params: { maxAttempts: 2 },
      tasks: [
        {
          chapterId: 'e-1',
          label: 'Lin',
          subtasks: [
            { id: 'v-1', label: 'Base look' },
            { id: 'v-2', label: 'Winter coat' },
          ],
        },
        {
          chapterId: 'e-3',
          label: 'Jade Sword',
          subtasks: [
            { id: 'base', label: world.language.translate('lookbook.base.name') },
            { id: 'v-5', label: 'Default' },
          ],
        },
        { chapterId: 'e-4', label: 'Wei', subtasks: [{ id: 'v-6', label: 'Base look' }] },
      ],
    });
    expect(lastToast(world.toasts)).toMatchObject({
      message: world.language.translate('lookbook.visual.started', { count: 3 }),
      tone: 'success',
    });
    expect(TestBed.inject(LookbookDialogsService).visual()).toBeNull();
  });

  it('sends only the entries that stay ticked and the attempts that were chosen', async () => {
    const world = createLookbookWorld({ book: sampleBook() });
    const dialog = await mount(world);
    await open(dialog, 3);

    await toggleEntry(dialog, 'e-1');
    await toggleEntry(dialog, 'e-2');
    await choose(dialog, 'lookbook-visual-attempts-options', '3');
    await startDrawing(dialog);

    expect(requestedEntries(world)).toEqual(['e-2', 'e-3', 'e-4']);
    expect(startRequest(world)['params']).toEqual({ maxAttempts: 3 });
  });

  it('keeps out the entries that another pipeline is already drawing', async () => {
    const world = createLookbookWorld({ book: sampleBook() });
    const dialog = await mount(world);
    await open(dialog, 3);
    await toggleEntry(dialog, 'e-3');
    await toggleEntry(dialog, 'e-4');
    await startDrawing(dialog);

    await open(dialog, 2);

    expect(entryInput(dialog, 'e-1').checked).toBe(false);
    expect(entryInput(dialog, 'e-1').disabled).toBe(true);
    expect(text(dialog, 'lookbook-visual-entry-e-1')).toContain(
      world.language.translate('lookbook.visual.busy'),
    );
    expect(entryInput(dialog, 'e-4').checked).toBe(true);

    await press(dialog, 'lookbook-visual-group-toggle-character');
    expect(entryInput(dialog, 'e-1').checked).toBe(false);
    expect(entryInput(dialog, 'e-4').checked).toBe(false);
  });

  it('reports a pipeline that finished', async () => {
    const world = createLookbookWorld({ book: sampleBook() });
    const dialog = await mount(world);
    await open(dialog, 3);
    await startDrawing(dialog);

    world.ipc.emit({ type: 'finished', pipeline: finishedSnapshot('completed', 0) });

    await eventually(dialog, () =>
      expect(lastToast(world.toasts)).toMatchObject({
        message: world.language.translate('lookbook.visual.done', { name: PROJECT_NAME }),
        tone: 'success',
      }),
    );
  });

  it('reports the entries that failed', async () => {
    const world = createLookbookWorld({ book: sampleBook() });
    const dialog = await mount(world);
    await open(dialog, 3);
    await startDrawing(dialog);

    world.ipc.emit({ type: 'finished', pipeline: finishedSnapshot('completed', 2) });

    await eventually(dialog, () =>
      expect(lastToast(world.toasts)).toMatchObject({
        message: world.language.translate('lookbook.visual.failed', {
          name: PROJECT_NAME,
          count: 2,
        }),
        tone: 'warning',
      }),
    );
  });

  it('reports a pipeline that was cancelled', async () => {
    const world = createLookbookWorld({ book: sampleBook() });
    const dialog = await mount(world);
    await open(dialog, 3);
    await startDrawing(dialog);

    world.ipc.emit({ type: 'finished', pipeline: finishedSnapshot('cancelled', 0) });

    await eventually(dialog, () =>
      expect(lastToast(world.toasts)).toMatchObject({
        message: world.language.translate('lookbook.visual.cancelled', { name: PROJECT_NAME }),
        tone: 'info',
      }),
    );
  });

  it('stays open and says why when the pipeline cannot start', async () => {
    const world = createLookbookWorld({ book: sampleBook() });
    const dialog = await mount(world);
    world.ipc.fail('pipeline_start', { code: 'io', detail: 'the agent is not installed' });
    await open(dialog, 3);

    await press(dialog, 'lookbook-visual-start');

    await eventually(dialog, () =>
      expect(lastToast(world.toasts)).toMatchObject({
        message: world.language.translate('common.errorGeneric', {
          detail: 'the agent is not installed',
        }),
        tone: 'danger',
      }),
    );
    expect(find(dialog, 'lookbook-visual-panel')).not.toBeNull();
    expect(isDisabled(dialog, 'lookbook-visual-start')).toBe(false);
  });

  it('closes without starting when cancelled', async () => {
    const world = createLookbookWorld({ book: sampleBook() });
    const dialog = await mount(world);
    await open(dialog, 3);

    await press(dialog, 'lookbook-visual-cancel');

    expect(find(dialog, 'lookbook-visual-panel')).toBeNull();
    expect(world.ipc.called('pipeline_start')).toBe(0);
  });
});
