import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PipelineSnapshot } from '@services/models/pipeline.models';
import { Storybook } from '@services/models/storybook.models';
import { rangeText } from '@shared/utils/format';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { eventually, find, flush, isDisabled, press, text } from '../../../../testing/dom';
import { choose } from '../../../../testing/library-fixtures';
import { enterWorkspace } from '../../../../testing/novel-fixtures';
import { chapterIdOf } from '../../../../testing/scripting-fixtures';
import { activeScope, AUDIOBOOK_PROJECT_ID } from '../../../../testing/storybook-fixtures';
import { chooseScope } from '../../../../testing/storybook-fixtures';
import { createStorybookWorld, defaultBook } from '../../../../testing/storybook-fixtures';
import { drawnChapter } from '../../../../testing/storybook-fixtures';
import { setChapterRange, startedStory } from '../../../../testing/storybook-fixtures';
import { storySnapshot } from '../../../../testing/storybook-fixtures';
import { StorybookWorld, storyTask } from '../../../../testing/storybook-fixtures';
import { lastToast } from '../../../../testing/toasts';
import { StorybookDialogsService } from '../storybook.dialogs.service';
import { StorybookBeatsDialog } from './beats.dialog';

const PROJECT_NAME = 'Alpha Audiobook';
const SCOPES = 'storybook-beats-scope';
const RANGE = 'storybook-beats-range';
const PANEL = 'storybook-beats-panel';

type Dialog = ComponentFixture<StorybookBeatsDialog>;

async function mount(): Promise<Dialog> {
  await enterWorkspace();
  const dialog = TestBed.createComponent(StorybookBeatsDialog);
  await flush(dialog);
  return dialog;
}

async function open(world: StorybookWorld, dialog: Dialog): Promise<void> {
  TestBed.inject(StorybookDialogsService).openBeats(AUDIOBOOK_PROJECT_ID);
  await flush(dialog);
  await eventually(dialog, () => expect(find(dialog, PANEL)).not.toBeNull());
  await eventually(dialog, () =>
    expect(text(dialog, 'storybook-beats-source')).toContain(PROJECT_NAME),
  );
  await eventually(dialog, () =>
    expect(world.ipc.called('production_storybook_get')).toBeGreaterThan(0),
  );
  await flush(dialog);
  await flush(dialog);
}

async function setUp(world: StorybookWorld): Promise<Dialog> {
  world.ipc.on('pipeline_start', startedStory('storybookBeats'));
  const dialog = await mount();
  await open(world, dialog);
  return dialog;
}

function worldWith(chapters: Storybook['chapters']): StorybookWorld {
  return createStorybookWorld({ book: { ...defaultBook(), chapters } });
}

function startText(dialog: Dialog): string {
  return text(dialog, 'storybook-beats-start');
}

function startArgs(world: StorybookWorld): Record<string, unknown> {
  return world.ipc.lastArgs('pipeline_start') as Record<string, unknown>;
}

async function start(dialog: Dialog): Promise<void> {
  await press(dialog, 'storybook-beats-start');
  await eventually(dialog, () => expect(find(dialog, PANEL)).toBeNull());
}

function finished(status: 'completed' | 'cancelled', failed: number): PipelineSnapshot {
  const outcome = failed > 0 ? 'failed' : 'completed';
  return storySnapshot('storybookBeats', status, [storyTask(2, outcome)], { failed });
}

describe('StorybookBeatsDialog', () => {
  it('stays closed until beats are requested', async () => {
    createStorybookWorld();
    const dialog = await mount();

    expect(find(dialog, PANEL)).toBeNull();
  });

  it('plans the voiced chapters that have no beats and skips the silent ones', async () => {
    const world = createStorybookWorld();
    const dialog = await setUp(world);

    expect(activeScope(dialog, SCOPES)).toBe('missing');
    expect(text(dialog, 'storybook-beats-scopes')).toContain(
      world.language.translate('storybook.beats.scope.missing.count', {
        count: 1,
        range: rangeText([2]),
      }),
    );
    expect(text(dialog, 'storybook-beats-plan-run')).toContain(
      world.language.translate('common.countChapters', { count: 1 }),
    );
    expect(text(dialog, 'storybook-beats-plan-silent')).toContain(
      world.language.translate('storybook.beats.warn.silent', { count: 1, range: '3' }),
    );
    expect(find(dialog, 'storybook-beats-overwrite')).toBeNull();
    expect(startText(dialog)).toContain('(1)');
    expect(isDisabled(dialog, 'storybook-beats-start')).toBe(false);
  });

  it('opens on the chapter range when every voiced chapter has beats', async () => {
    const world = worldWith([drawnChapter(1), drawnChapter(2)]);
    const dialog = await setUp(world);

    expect(activeScope(dialog, SCOPES)).toBe('range');
    expect((find(dialog, `${RANGE}-from`) as HTMLInputElement).value).toBe('1');
    expect((find(dialog, `${RANGE}-to`) as HTMLInputElement).value).toBe('2');
    expect(text(dialog, 'storybook-beats-plan-keep')).toContain(
      world.language.translate('storybook.beats.sum.keep.count', { count: 2, range: '1–2' }),
    );
    expect(isDisabled(dialog, 'storybook-beats-start')).toBe(true);
  });

  it('says nothing is left to write when the missing scope has no chapter', async () => {
    const world = worldWith([drawnChapter(1), drawnChapter(2)]);
    const dialog = await setUp(world);

    await chooseScope(dialog, SCOPES, 'missing');

    expect(text(dialog, 'storybook-beats-scopes')).toContain(
      world.language.translate('storybook.beats.scope.missing.none'),
    );
    expect(isDisabled(dialog, 'storybook-beats-start')).toBe(true);
  });

  it('rewrites the chapters that already have beats once overwrite is on', async () => {
    const world = worldWith([drawnChapter(1), drawnChapter(2)]);
    const dialog = await setUp(world);

    (find(dialog, 'storybook-beats-overwrite') as HTMLInputElement).click();
    await flush(dialog);

    expect(startText(dialog)).toContain('(2)');
    expect(text(dialog, 'storybook-beats-plan-keep')).toBe('—');
    expect(isDisabled(dialog, 'storybook-beats-start')).toBe(false);
  });

  it('covers the whole book when every chapter is chosen', async () => {
    const world = createStorybookWorld();
    const dialog = await setUp(world);

    await chooseScope(dialog, SCOPES, 'all');
    (find(dialog, 'storybook-beats-overwrite') as HTMLInputElement).click();
    await flush(dialog);
    await start(dialog);

    const tasks = startArgs(world)['tasks'] as { chapterId: string }[];
    expect(tasks.map((task) => task.chapterId)).toEqual([chapterIdOf(1), chapterIdOf(2)]);
  });

  it('keeps the chapters that already have beats when overwrite is off', async () => {
    const world = createStorybookWorld();
    const dialog = await setUp(world);

    await chooseScope(dialog, SCOPES, 'all');

    expect(text(dialog, 'storybook-beats-plan-keep')).toContain(
      world.language.translate('storybook.beats.sum.keep.count', { count: 1, range: '1' }),
    );
    expect(startText(dialog)).toContain('(1)');
  });

  it('limits the plan to the range of chapters that was typed', async () => {
    const world = worldWith([drawnChapter(1), drawnChapter(2), drawnChapter(3)]);
    const dialog = await setUp(world);

    await setChapterRange(dialog, RANGE, '2', '3');
    (find(dialog, 'storybook-beats-overwrite') as HTMLInputElement).click();
    await flush(dialog);

    expect(activeScope(dialog, SCOPES)).toBe('range');
    expect(startText(dialog)).toContain('(2)');
  });

  it('keeps the range inside the chapters of the book', async () => {
    const world = createStorybookWorld();
    const dialog = await setUp(world);

    await setChapterRange(dialog, RANGE, '0', '9');

    expect((find(dialog, `${RANGE}-from`) as HTMLInputElement).value).toBe('1');
    expect((find(dialog, `${RANGE}-to`) as HTMLInputElement).value).toBe('3');
  });

  it('sends the chapters to write with the default options', async () => {
    const world = createStorybookWorld();
    const dialog = await setUp(world);

    await start(dialog);

    expect(startArgs(world)).toMatchObject({
      kind: 'storybookBeats',
      projectId: AUDIOBOOK_PROJECT_ID,
      tasks: [{ chapterId: chapterIdOf(2), label: 'Chapter 2' }],
      params: { beatSeconds: 8, maxAttempts: 2 },
    });
  });

  it('sends the seconds per beat and the attempts that were chosen', async () => {
    const world = createStorybookWorld();
    const dialog = await setUp(world);

    await choose(dialog, 'storybook-beats-seconds-options', '12s');
    await choose(dialog, 'storybook-beats-attempts-options', '3');
    await start(dialog);

    expect(startArgs(world)).toMatchObject({ params: { beatSeconds: 12, maxAttempts: 3 } });
  });

  it('announces the run and closes the dialog', async () => {
    const world = createStorybookWorld();
    const dialog = await setUp(world);

    await start(dialog);

    expect(lastToast(world.toasts)).toMatchObject({
      message: world.language.translate('storybook.beats.started', { count: 1 }),
      tone: 'success',
    });
    expect(TestBed.inject(StorybookDialogsService).beats()).toBeNull();
  });

  it('keeps the dialog open and reports a run that could not start', async () => {
    const world = createStorybookWorld();
    const dialog = await setUp(world);
    world.ipc.fail('pipeline_start', { code: 'task', detail: 'agent missing' });

    await press(dialog, 'storybook-beats-start');

    expect(lastToast(world.toasts)).toMatchObject({
      message: world.language.translate('common.errorGeneric', { detail: 'agent missing' }),
      tone: 'danger',
    });
    expect(find(dialog, PANEL)).not.toBeNull();
    expect(isDisabled(dialog, 'storybook-beats-start')).toBe(false);
  });

  it('skips a chapter that another pipeline is already splitting', async () => {
    const world = createStorybookWorld();
    const dialog = await setUp(world);
    await start(dialog);

    await open(world, dialog);
    await chooseScope(dialog, SCOPES, 'all');

    expect(text(dialog, 'storybook-beats-plan-busy')).toContain(
      world.language.translate('storybook.beats.warn.busy', { count: 1, range: '2' }),
    );
    expect(isDisabled(dialog, 'storybook-beats-start')).toBe(true);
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
        world.language.translate('storybook.beats.done', { name: PROJECT_NAME }),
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
        message: world.language.translate('storybook.beats.failed', {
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
        message: world.language.translate('storybook.beats.cancelled', { name: PROJECT_NAME }),
        tone: 'info',
      }),
    );
  });

  it('closes without starting anything when it is cancelled', async () => {
    const world = createStorybookWorld();
    const dialog = await setUp(world);

    await press(dialog, 'storybook-beats-cancel');

    expect(find(dialog, PANEL)).toBeNull();
    expect(world.ipc.called('pipeline_start')).toBe(0);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});
