import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PipelineSnapshot, TaskRequest } from '@services/models/pipeline.models';
import { Storybook, StorybookChapter } from '@services/models/storybook.models';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { eventually, find, flush, isDisabled, press, text } from '../../../../testing/dom';
import { choose } from '../../../../testing/library-fixtures';
import { enterWorkspace } from '../../../../testing/novel-fixtures';
import { chapterIdOf } from '../../../../testing/scripting-fixtures';
import { activeScope, AUDIOBOOK_PROJECT_ID } from '../../../../testing/storybook-fixtures';
import { chooseScope } from '../../../../testing/storybook-fixtures';
import { createStorybookWorld, defaultBook } from '../../../../testing/storybook-fixtures';
import { FIRST_IMAGE } from '../../../../testing/storybook-fixtures';
import { drawnChapter, setChapterRange } from '../../../../testing/storybook-fixtures';
import { startedStory, storySnapshot, storyTask } from '../../../../testing/storybook-fixtures';
import { planSubtask, StorybookWorld } from '../../../../testing/storybook-fixtures';
import { lastToast } from '../../../../testing/toasts';
import { StorybookDialogsService } from '../storybook.dialogs.service';
import { StorybookImagesDialog } from './images.dialog';

const PROJECT_NAME = 'Alpha Audiobook';
const SCOPES = 'storybook-images-scope';
const RANGE = 'storybook-images-range';
const PANEL = 'storybook-images-panel';

type Dialog = ComponentFixture<StorybookImagesDialog>;

async function mount(): Promise<Dialog> {
  await enterWorkspace();
  const dialog = TestBed.createComponent(StorybookImagesDialog);
  await flush(dialog);
  return dialog;
}

async function open(world: StorybookWorld, dialog: Dialog): Promise<void> {
  TestBed.inject(StorybookDialogsService).openImages(AUDIOBOOK_PROJECT_ID);
  await flush(dialog);
  await eventually(dialog, () => expect(find(dialog, PANEL)).not.toBeNull());
  await eventually(dialog, () =>
    expect(text(dialog, 'storybook-images-source')).toContain(PROJECT_NAME),
  );
  await eventually(dialog, () =>
    expect(world.ipc.called('production_storybook_get')).toBeGreaterThan(0),
  );
  await flush(dialog);
  await flush(dialog);
}

async function setUp(world: StorybookWorld): Promise<Dialog> {
  world.ipc.on('pipeline_start', startedStory('storybookImages'));
  const dialog = await mount();
  await open(world, dialog);
  return dialog;
}

function worldWith(chapters: Storybook['chapters']): StorybookWorld {
  return createStorybookWorld({ book: { ...defaultBook(), chapters } });
}

function fullyDrawn(seq: number): StorybookChapter {
  const chapter = drawnChapter(seq);
  chapter.beats.forEach((beat) => (beat.image = FIRST_IMAGE));
  return chapter;
}

function startText(dialog: Dialog): string {
  return text(dialog, 'storybook-images-start');
}

function startArgs(world: StorybookWorld): Record<string, unknown> {
  return world.ipc.lastArgs('pipeline_start') as Record<string, unknown>;
}

function startedTasks(world: StorybookWorld): TaskRequest[] {
  return startArgs(world)['tasks'] as TaskRequest[];
}

async function start(dialog: Dialog): Promise<void> {
  await press(dialog, 'storybook-images-start');
  await eventually(dialog, () => expect(find(dialog, PANEL)).toBeNull());
}

async function toggleRedraw(dialog: Dialog): Promise<void> {
  (find(dialog, 'storybook-images-redraw') as HTMLInputElement).click();
  await flush(dialog);
}

function finished(status: 'completed' | 'cancelled', failed: number): PipelineSnapshot {
  const outcome = failed > 0 ? 'failed' : 'completed';
  const subtask = planSubtask('beat-2', outcome, failed > 0 ? 'engine offline' : '');
  return storySnapshot('storybookImages', status, [storyTask(1, outcome, [subtask])], { failed });
}

describe('StorybookImagesDialog', () => {
  it('stays closed until images are requested', async () => {
    createStorybookWorld();
    const dialog = await mount();

    expect(find(dialog, PANEL)).toBeNull();
  });

  it('plans the chapters that still have beats without a picture', async () => {
    const world = createStorybookWorld();
    const dialog = await setUp(world);

    expect(activeScope(dialog, SCOPES)).toBe('missing');
    expect(text(dialog, 'storybook-images-scopes')).toContain(
      world.language.translate('storybook.images.scope.missing.count', { count: 1, range: '1' }),
    );
    expect(text(dialog, 'storybook-images-source')).toContain(
      world.language.translate('storybook.images.beatCount', { count: 2 }),
    );
    expect(text(dialog, 'storybook-images-plan-images')).toBe('1');
    expect(startText(dialog)).toContain('(1)');
    expect(find(dialog, 'storybook-images-redraw')).toBeNull();
    expect(find(dialog, 'storybook-images-plan-empty')).toBeNull();
  });

  it('opens on the chapter range when every picture is drawn', async () => {
    const world = worldWith([fullyDrawn(1), fullyDrawn(2)]);
    const dialog = await setUp(world);

    expect(activeScope(dialog, SCOPES)).toBe('range');
    expect(text(dialog, 'storybook-images-plan-done')).toContain(
      world.language.translate('storybook.images.sum.done.count', { count: 2, range: '1–2' }),
    );
    expect(text(dialog, 'storybook-images-plan-images')).toBe('0');
    expect(isDisabled(dialog, 'storybook-images-start')).toBe(true);
  });

  it('draws every beat again once redraw is on', async () => {
    const world = worldWith([fullyDrawn(1), fullyDrawn(2)]);
    const dialog = await setUp(world);

    await toggleRedraw(dialog);

    expect(text(dialog, 'storybook-images-plan-images')).toBe('4');
    expect(startText(dialog)).toContain('(2)');
    expect(isDisabled(dialog, 'storybook-images-start')).toBe(false);
  });

  it('says there is nothing left when the missing scope has no chapter', async () => {
    const world = worldWith([fullyDrawn(1)]);
    const dialog = await setUp(world);

    await chooseScope(dialog, SCOPES, 'missing');

    expect(text(dialog, 'storybook-images-scopes')).toContain(
      world.language.translate('storybook.images.scope.missing.none'),
    );
    expect(isDisabled(dialog, 'storybook-images-start')).toBe(true);
  });

  it('warns about the chapters that have no beats to draw', async () => {
    const world = createStorybookWorld();
    const dialog = await setUp(world);

    await chooseScope(dialog, SCOPES, 'all');

    expect(text(dialog, 'storybook-images-plan-empty')).toContain(
      world.language.translate('storybook.images.warn.empty', { count: 2, range: '2–3' }),
    );
    expect(startText(dialog)).toContain('(1)');
  });

  it('limits the plan to the range of chapters that was typed', async () => {
    const world = worldWith([drawnChapter(1), drawnChapter(2), drawnChapter(3)]);
    const dialog = await setUp(world);

    await setChapterRange(dialog, RANGE, '2', '3');

    expect(activeScope(dialog, SCOPES)).toBe('range');
    expect(startText(dialog)).toContain('(2)');
    expect(text(dialog, 'storybook-images-plan-images')).toBe('2');
  });

  it('keeps the range inside the chapters of the book', async () => {
    const world = createStorybookWorld();
    const dialog = await setUp(world);

    await setChapterRange(dialog, RANGE, '0', '9');

    expect((find(dialog, `${RANGE}-from`) as HTMLInputElement).value).toBe('1');
    expect((find(dialog, `${RANGE}-to`) as HTMLInputElement).value).toBe('3');
  });

  it('asks only for the beats that have no picture', async () => {
    const world = createStorybookWorld();
    const dialog = await setUp(world);

    await start(dialog);

    expect(startArgs(world)).toMatchObject({
      kind: 'storybookImages',
      projectId: AUDIOBOOK_PROJECT_ID,
      params: { engine: 'codex', redraw: false, maxAttempts: 2 },
    });
    expect(startedTasks(world)).toEqual([
      {
        chapterId: chapterIdOf(1),
        label: 'Chapter 1',
        subtasks: [{ id: 'beat-2', label: 'Beat 2' }],
      },
    ]);
  });

  it('asks for every beat and the attempts that were chosen when redrawing', async () => {
    const world = createStorybookWorld();
    const dialog = await setUp(world);

    await chooseScope(dialog, SCOPES, 'all');
    await toggleRedraw(dialog);
    await choose(dialog, 'storybook-images-attempts-options', '3');
    await start(dialog);

    expect(startArgs(world)).toMatchObject({ params: { redraw: true, maxAttempts: 3 } });
    expect(startedTasks(world)[0].subtasks?.map((subtask) => subtask.id)).toEqual([
      'beat-1',
      'beat-2',
    ]);
  });

  it('announces the run and closes the dialog', async () => {
    const world = createStorybookWorld();
    const dialog = await setUp(world);

    await start(dialog);

    expect(lastToast(world.toasts)).toMatchObject({
      message: world.language.translate('storybook.images.started', { count: 1 }),
      tone: 'success',
    });
    expect(TestBed.inject(StorybookDialogsService).images()).toBeNull();
  });

  it('keeps the dialog open and reports a run that could not start', async () => {
    const world = createStorybookWorld();
    const dialog = await setUp(world);
    world.ipc.fail('pipeline_start', { code: 'task', detail: 'codex missing' });

    await press(dialog, 'storybook-images-start');

    expect(lastToast(world.toasts)).toMatchObject({
      message: world.language.translate('common.errorGeneric', { detail: 'codex missing' }),
      tone: 'danger',
    });
    expect(find(dialog, PANEL)).not.toBeNull();
    expect(isDisabled(dialog, 'storybook-images-start')).toBe(false);
  });

  it('skips a chapter whose pictures are already being drawn', async () => {
    const world = createStorybookWorld();
    const dialog = await setUp(world);
    await start(dialog);

    await open(world, dialog);
    await chooseScope(dialog, SCOPES, 'all');

    expect(text(dialog, 'storybook-images-plan-busy')).toContain(
      world.language.translate('storybook.images.warn.busy', { count: 1, range: '1' }),
    );
    expect(isDisabled(dialog, 'storybook-images-start')).toBe(true);
  });

  it('reloads the book and announces a finished run', async () => {
    const world = createStorybookWorld();
    const dialog = await setUp(world);
    await start(dialog);
    const reads = world.ipc.called('production_storybook_get');
    const modules = world.ipc.called('project_modules');

    world.ipc.emit({ type: 'finished', pipeline: finished('completed', 0) });
    await eventually(dialog, () =>
      expect(lastToast(world.toasts)?.message).toBe(
        world.language.translate('storybook.images.done', { name: PROJECT_NAME }),
      ),
    );

    expect(world.ipc.called('production_storybook_get')).toBe(reads + 1);
    expect(world.ipc.called('project_modules')).toBeGreaterThan(modules);
    expect(lastToast(world.toasts)?.tone).toBe('success');
  });

  it('warns about the chapters that failed', async () => {
    const world = createStorybookWorld();
    const dialog = await setUp(world);
    await start(dialog);

    world.ipc.emit({ type: 'finished', pipeline: finished('completed', 1) });
    await eventually(dialog, () =>
      expect(lastToast(world.toasts)).toMatchObject({
        message: world.language.translate('storybook.images.failed', {
          name: PROJECT_NAME,
          count: 1,
        }),
        tone: 'warning',
      }),
    );
  });

  it('tells that the run was cancelled', async () => {
    const world = createStorybookWorld();
    const dialog = await setUp(world);
    await start(dialog);

    world.ipc.emit({ type: 'finished', pipeline: finished('cancelled', 0) });
    await eventually(dialog, () =>
      expect(lastToast(world.toasts)).toMatchObject({
        message: world.language.translate('storybook.images.cancelled', { name: PROJECT_NAME }),
        tone: 'info',
      }),
    );
  });

  it('closes without starting anything when it is cancelled', async () => {
    const world = createStorybookWorld();
    const dialog = await setUp(world);

    await press(dialog, 'storybook-images-cancel');

    expect(find(dialog, PANEL)).toBeNull();
    expect(world.ipc.called('pipeline_start')).toBe(0);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});
