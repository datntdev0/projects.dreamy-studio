import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PipelineSnapshot, TaskRequest } from '@services/models/pipeline.models';
import { formatCount } from '@shared/utils/format';
import { describe, expect, it } from 'vitest';

import { all, commit, eventually, find, flush, isDisabled, press } from '../../../../testing/dom';
import { text, type } from '../../../../testing/dom';
import { choose } from '../../../../testing/library-fixtures';
import { createLookbookWorld, LOOKBOOK_PROJECT_ID } from '../../../../testing/lookbook-fixtures';
import { lookbookBook, lookbookEntry, LookbookWorld } from '../../../../testing/lookbook-fixtures';
import { enterWorkspace } from '../../../../testing/novel-fixtures';
import { pipelineTask } from '../../../../testing/pipelines';
import { chapterIdOf, FILM_PROJECT_ID } from '../../../../testing/scripting-fixtures';
import { scriptSnapshot } from '../../../../testing/scripting-fixtures';
import { lastToast } from '../../../../testing/toasts';
import { LookbookDialogsService } from '../lookbook.dialogs.service';
import { LookbookDescribeDialog } from './describe.dialog';

const PROJECT_NAME = 'Film From Novel';
const CHAPTERS = 7;
const KINDS = ['character', 'location', 'artifact'];

function runningSnapshot(args: Record<string, unknown> | undefined): PipelineSnapshot {
  const tasks = (args?.['tasks'] as TaskRequest[]).map((task, index) => ({
    ...pipelineTask('running', 0, task.chapterId),
    id: index + 1,
  }));
  return scriptSnapshot(LOOKBOOK_PROJECT_ID, 'running', tasks, {
    kind: 'lookbookDescription',
    params: args?.['params'] as Record<string, unknown>,
  });
}

function finishedSnapshot(status: 'completed' | 'cancelled', failed: number): PipelineSnapshot {
  const task = pipelineTask(failed > 0 ? 'failed' : 'completed', 1, chapterIdOf(1));
  return scriptSnapshot(LOOKBOOK_PROJECT_ID, status, [task], {
    kind: 'lookbookDescription',
    failed,
  });
}

function countOf(world: LookbookWorld, count: number): string {
  return world.language.translate('common.countChapters', { count });
}

function idsOf(from: number, to: number): string[] {
  return Array.from({ length: to - from + 1 }, (_, index) => chapterIdOf(from + index));
}

async function mount(world: LookbookWorld): Promise<ComponentFixture<LookbookDescribeDialog>> {
  world.ipc.on('pipeline_start', runningSnapshot);
  await enterWorkspace();
  const dialog = TestBed.createComponent(LookbookDescribeDialog);
  await flush(dialog);
  return dialog;
}

async function open(
  dialog: ComponentFixture<LookbookDescribeDialog>,
  world: LookbookWorld,
  planRun: number,
  projectId = LOOKBOOK_PROJECT_ID,
): Promise<void> {
  TestBed.inject(LookbookDialogsService).openDescribe(projectId);
  await flush(dialog);
  await eventually(dialog, () =>
    expect(text(dialog, 'lookbook-describe-plan-run')).toContain(countOf(world, planRun)),
  );
  await eventually(dialog, () =>
    expect((find(dialog, 'lookbook-describe-range-to') as HTMLInputElement).value).toBe(
      String(CHAPTERS),
    ),
  );
}

function activeScope(dialog: ComponentFixture<LookbookDescribeDialog>): string | undefined {
  return all(dialog, 'lookbook-describe-scope').find((item) => item.classList.contains('is-on'))
    ?.dataset['mode'];
}

async function chooseScope(dialog: ComponentFixture<LookbookDescribeDialog>, mode: string) {
  const option = all(dialog, 'lookbook-describe-scope').find(
    (item) => item.dataset['mode'] === mode,
  );
  option?.querySelector<HTMLInputElement>('input')?.click();
  await flush(dialog);
}

async function setRange(
  dialog: ComponentFixture<LookbookDescribeDialog>,
  from: string,
  to: string,
): Promise<void> {
  await chooseScope(dialog, 'range');
  await type(dialog, 'lookbook-describe-range-from', from);
  await commit(dialog, 'lookbook-describe-range-from');
  await type(dialog, 'lookbook-describe-range-to', to);
  await commit(dialog, 'lookbook-describe-range-to');
}

async function startWriting(dialog: ComponentFixture<LookbookDescribeDialog>): Promise<void> {
  await press(dialog, 'lookbook-describe-start');
  await eventually(dialog, () => expect(find(dialog, 'lookbook-describe-panel')).toBeNull());
}

function startRequest(world: LookbookWorld): Record<string, unknown> {
  return world.ipc.lastArgs('pipeline_start') as Record<string, unknown>;
}

function startParams(world: LookbookWorld): Record<string, unknown> {
  return startRequest(world)['params'] as Record<string, unknown>;
}

function requestedChapters(world: LookbookWorld): string[] {
  return (startRequest(world)['tasks'] as TaskRequest[]).map((task) => task.chapterId);
}

describe('LookbookDescribeDialog', () => {
  it('stays closed until a description is requested', async () => {
    const dialog = await mount(createLookbookWorld({ chapters: CHAPTERS }));

    expect(find(dialog, 'lookbook-describe-panel')).toBeNull();
  });

  it('plans every chapter that has no lookbook entry yet', async () => {
    const world = createLookbookWorld({ chapters: CHAPTERS });
    const dialog = await mount(world);

    await open(dialog, world, CHAPTERS);

    expect(activeScope(dialog)).toBe('missing');
    expect(text(dialog, 'lookbook-describe-plan-batches')).toBe('2');
    expect(text(dialog, 'lookbook-describe-plan-covered')).toBe('—');
    expect(text(dialog, 'lookbook-describe-plan-words')).toBe(formatCount(2800));
    expect(text(dialog, 'lookbook-describe-start')).toContain('(2)');
    expect(find(dialog, 'lookbook-describe-plan-busy')).toBeNull();
    expect(text(dialog, 'lookbook-describe-source')).toContain(PROJECT_NAME);
  });

  it('skips the chapters that are already in the lookbook until all are chosen', async () => {
    const world = createLookbookWorld({
      chapters: CHAPTERS,
      book: lookbookBook([
        lookbookEntry('e-1', 'character', 'Lin', { chapters: idsOf(1, 2) }),
        lookbookEntry('e-2', 'location', 'Old City', { chapters: [chapterIdOf(2)] }),
      ]),
    });
    const dialog = await mount(world);
    await open(dialog, world, CHAPTERS - 2);

    expect(text(dialog, 'lookbook-describe-plan-covered')).toBe('—');

    await chooseScope(dialog, 'all');

    expect(activeScope(dialog)).toBe('all');
    await eventually(dialog, () =>
      expect(text(dialog, 'lookbook-describe-plan-covered')).toBe(
        world.language.translate('lookbook.describe.sum.covered.count', { count: 2, range: '1–2' }),
      ),
    );
    expect(text(dialog, 'lookbook-describe-plan-run')).toContain(countOf(world, CHAPTERS));
    await startWriting(dialog);
    expect(requestedChapters(world)).toEqual([chapterIdOf(1), chapterIdOf(6)]);
  });

  it('opens on the range scope when every chapter is already covered', async () => {
    const world = createLookbookWorld({
      chapters: CHAPTERS,
      book: lookbookBook([
        lookbookEntry('e-1', 'character', 'Lin', { chapters: idsOf(1, CHAPTERS) }),
      ]),
    });
    const dialog = await mount(world);

    await open(dialog, world, CHAPTERS);

    expect(activeScope(dialog)).toBe('range');
    expect(text(dialog, 'lookbook-describe-plan-covered')).toBe(
      world.language.translate('lookbook.describe.sum.covered.count', {
        count: CHAPTERS,
        range: `1–${CHAPTERS}`,
      }),
    );
    expect(isDisabled(dialog, 'lookbook-describe-start')).toBe(false);
  });

  it('reads only the chapters of the range that was typed', async () => {
    const world = createLookbookWorld({ chapters: CHAPTERS });
    const dialog = await mount(world);
    await open(dialog, world, CHAPTERS);

    await setRange(dialog, '3', '4');

    expect(activeScope(dialog)).toBe('range');
    expect(text(dialog, 'lookbook-describe-plan-run')).toContain(countOf(world, 2));
    expect(text(dialog, 'lookbook-describe-plan-batches')).toBe('1');
    await startWriting(dialog);
    expect(requestedChapters(world)).toEqual([chapterIdOf(3)]);
    expect((startParams(world)['batches'] as Record<string, string[]>)[chapterIdOf(3)]).toEqual(
      idsOf(3, 4),
    );
  });

  it('keeps the range inside the chapters of the novel', async () => {
    const world = createLookbookWorld({ chapters: CHAPTERS });
    const dialog = await mount(world);
    await open(dialog, world, CHAPTERS);
    await chooseScope(dialog, 'range');

    await type(dialog, 'lookbook-describe-range-to', '99');
    await commit(dialog, 'lookbook-describe-range-to');
    expect((find(dialog, 'lookbook-describe-range-to') as HTMLInputElement).value).toBe(
      String(CHAPTERS),
    );

    await type(dialog, 'lookbook-describe-range-from', '0');
    await commit(dialog, 'lookbook-describe-range-from');
    expect((find(dialog, 'lookbook-describe-range-from') as HTMLInputElement).value).toBe('1');
  });

  it('splits the chapters into batches of the size that was chosen', async () => {
    const world = createLookbookWorld({ chapters: CHAPTERS });
    const dialog = await mount(world);
    await open(dialog, world, CHAPTERS);

    await choose(dialog, 'lookbook-describe-batch-options', '3');

    expect(text(dialog, 'lookbook-describe-plan-batches')).toBe('3');
    await startWriting(dialog);
    expect(startRequest(world)).toMatchObject({
      kind: 'lookbookDescription',
      projectId: LOOKBOOK_PROJECT_ID,
      tasks: [
        { chapterId: chapterIdOf(1) },
        { chapterId: chapterIdOf(4) },
        { chapterId: chapterIdOf(7) },
      ],
      params: {
        kinds: KINDS,
        maxAttempts: 2,
        batches: {
          [chapterIdOf(1)]: idsOf(1, 3),
          [chapterIdOf(4)]: idsOf(4, 6),
          [chapterIdOf(7)]: [chapterIdOf(7)],
        },
      },
    });
  });

  it('sends only the kinds that stay ticked and the attempts that were chosen', async () => {
    const world = createLookbookWorld({ chapters: CHAPTERS });
    const dialog = await mount(world);
    await open(dialog, world, CHAPTERS);

    await press(dialog, 'lookbook-describe-kind-character');
    await choose(dialog, 'lookbook-describe-attempts-options', '3');
    await startWriting(dialog);

    expect(startParams(world)).toMatchObject({ kinds: ['location', 'artifact'], maxAttempts: 3 });
  });

  it('cannot start without a kind', async () => {
    const world = createLookbookWorld({ chapters: CHAPTERS });
    const dialog = await mount(world);
    await open(dialog, world, CHAPTERS);

    for (const kind of KINDS) {
      await press(dialog, `lookbook-describe-kind-${kind}`);
    }

    expect(isDisabled(dialog, 'lookbook-describe-start')).toBe(true);

    await press(dialog, 'lookbook-describe-kind-location');

    expect(isDisabled(dialog, 'lookbook-describe-start')).toBe(false);
  });

  it('starts the pipeline, tells how many chapters it reads and closes', async () => {
    const world = createLookbookWorld({ chapters: CHAPTERS });
    const dialog = await mount(world);
    await open(dialog, world, CHAPTERS);

    await startWriting(dialog);

    expect(requestedChapters(world)).toEqual([chapterIdOf(1), chapterIdOf(6)]);
    expect(lastToast(world.toasts)).toMatchObject({
      message: world.language.translate('lookbook.describe.started', { count: CHAPTERS }),
      tone: 'success',
    });
    expect(TestBed.inject(LookbookDialogsService).describe()).toBeNull();
  });

  it('warns about chapters that another pipeline is already describing', async () => {
    const world = createLookbookWorld({ chapters: CHAPTERS });
    const dialog = await mount(world);
    await open(dialog, world, CHAPTERS);
    await setRange(dialog, '2', '3');
    await startWriting(dialog);

    await open(dialog, world, CHAPTERS - 2);
    await chooseScope(dialog, 'all');

    expect(text(dialog, 'lookbook-describe-plan-busy')).toBe(
      world.language.translate('lookbook.describe.warn.busy', { count: 2, range: '2–3' }),
    );
    expect(text(dialog, 'lookbook-describe-plan-run')).toContain(countOf(world, CHAPTERS - 2));
    await startWriting(dialog);
    expect(requestedChapters(world)).toEqual([chapterIdOf(1)]);
    expect((startParams(world)['batches'] as Record<string, string[]>)[chapterIdOf(1)]).toEqual(
      [1, 4, 5, 6, 7].map(chapterIdOf),
    );
  });

  it('reports a pipeline that finished and reloads the lookbook', async () => {
    const world = createLookbookWorld({ chapters: CHAPTERS });
    const dialog = await mount(world);
    await open(dialog, world, CHAPTERS);
    await startWriting(dialog);
    const loads = world.ipc.called('lookbook_get');
    const refreshes = world.ipc.called('project_modules');

    world.ipc.emit({ type: 'finished', pipeline: finishedSnapshot('completed', 0) });

    await eventually(dialog, () =>
      expect(lastToast(world.toasts)).toMatchObject({
        message: world.language.translate('lookbook.describe.done', { name: PROJECT_NAME }),
        tone: 'success',
      }),
    );
    expect(world.ipc.called('project_modules')).toBeGreaterThan(refreshes);
    expect(world.ipc.called('lookbook_get')).toBeGreaterThanOrEqual(loads);
  });

  it('reports the batches that failed', async () => {
    const world = createLookbookWorld({ chapters: CHAPTERS });
    const dialog = await mount(world);
    await open(dialog, world, CHAPTERS);
    await startWriting(dialog);

    world.ipc.emit({ type: 'finished', pipeline: finishedSnapshot('completed', 2) });

    await eventually(dialog, () =>
      expect(lastToast(world.toasts)).toMatchObject({
        message: world.language.translate('lookbook.describe.failed', {
          name: PROJECT_NAME,
          count: 2,
        }),
        tone: 'warning',
      }),
    );
  });

  it('reports a pipeline that was cancelled', async () => {
    const world = createLookbookWorld({ chapters: CHAPTERS });
    const dialog = await mount(world);
    await open(dialog, world, CHAPTERS);
    await startWriting(dialog);

    world.ipc.emit({ type: 'finished', pipeline: finishedSnapshot('cancelled', 0) });

    await eventually(dialog, () =>
      expect(lastToast(world.toasts)).toMatchObject({
        message: world.language.translate('lookbook.describe.cancelled', { name: PROJECT_NAME }),
        tone: 'info',
      }),
    );
  });

  it('stays open and says why when the pipeline cannot start', async () => {
    const world = createLookbookWorld({ chapters: CHAPTERS });
    const dialog = await mount(world);
    world.ipc.fail('pipeline_start', { code: 'io', detail: 'the agent is not installed' });
    await open(dialog, world, CHAPTERS);

    await press(dialog, 'lookbook-describe-start');

    await eventually(dialog, () =>
      expect(lastToast(world.toasts)).toMatchObject({
        message: world.language.translate('common.errorGeneric', {
          detail: 'the agent is not installed',
        }),
        tone: 'danger',
      }),
    );
    expect(find(dialog, 'lookbook-describe-panel')).not.toBeNull();
    expect(isDisabled(dialog, 'lookbook-describe-start')).toBe(false);
  });

  it('has nothing to read for a project without a novel', async () => {
    const world = createLookbookWorld({ chapters: CHAPTERS });
    const dialog = await mount(world);

    TestBed.inject(LookbookDialogsService).openDescribe(FILM_PROJECT_ID);
    await flush(dialog);

    await eventually(dialog, () =>
      expect(text(dialog, 'lookbook-describe-source')).toContain(
        world.language.translate('lookbook.describe.noNovel'),
      ),
    );
    expect(text(dialog, 'lookbook-describe-plan-run')).toBe(
      world.language.translate('novel.translation.run.sum.none'),
    );
    expect(isDisabled(dialog, 'lookbook-describe-start')).toBe(true);
  });

  it('closes without starting when cancelled', async () => {
    const world = createLookbookWorld({ chapters: CHAPTERS });
    const dialog = await mount(world);
    await open(dialog, world, CHAPTERS);

    await press(dialog, 'lookbook-describe-cancel');

    expect(find(dialog, 'lookbook-describe-panel')).toBeNull();
    expect(world.ipc.called('pipeline_start')).toBe(0);
  });
});
