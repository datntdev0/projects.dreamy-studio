import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PipelineSnapshot, TaskRequest } from '@services/models/pipeline.models';
import { Script } from '@services/models/scripting.models';
import { describe, expect, it } from 'vitest';

import { all, commit, eventually, find, flush, isDisabled } from '../../../../testing/dom';
import { press, text, type } from '../../../../testing/dom';
import { choose } from '../../../../testing/library-fixtures';
import { enterWorkspace } from '../../../../testing/novel-fixtures';
import { pipelineTask } from '../../../../testing/pipelines';
import { AUDIOBOOK_PROJECT_ID, audiobookScript } from '../../../../testing/scripting-fixtures';
import { chapterIdOf, chapterUnitWith } from '../../../../testing/scripting-fixtures';
import { createScriptingWorld, scriptBlock } from '../../../../testing/scripting-fixtures';
import { ScriptingWorld, scriptSnapshot } from '../../../../testing/scripting-fixtures';
import { lastToast } from '../../../../testing/toasts';
import { ScriptingDialogsService } from '../scripting.dialogs.service';
import { ScriptingWriteDialog } from './write.dialog';

const PROJECT_NAME = 'Alpha Audiobook';

function writtenChapters(seqs: number[]): Script {
  return audiobookScript(
    seqs.map((seq) => chapterUnitWith(seq, [scriptBlock('B1', 'narration', 'Written.')])),
  );
}

function runningSnapshot(args: Record<string, unknown> | undefined): PipelineSnapshot {
  const tasks = (args?.['tasks'] as TaskRequest[]).map((task, index) => ({
    ...pipelineTask('running', 0, task.chapterId),
    id: index + 1,
  }));
  return scriptSnapshot(AUDIOBOOK_PROJECT_ID, 'running', tasks);
}

function finishedSnapshot(status: 'completed' | 'cancelled', failed: number): PipelineSnapshot {
  const task = pipelineTask(failed > 0 ? 'failed' : 'completed', 1, chapterIdOf(1));
  return scriptSnapshot(AUDIOBOOK_PROJECT_ID, status, [task], { failed });
}

async function mount(world: ScriptingWorld): Promise<ComponentFixture<ScriptingWriteDialog>> {
  world.ipc.on('pipeline_start', runningSnapshot);
  await enterWorkspace();
  const dialog = TestBed.createComponent(ScriptingWriteDialog);
  await flush(dialog);
  return dialog;
}

async function open(
  dialog: ComponentFixture<ScriptingWriteDialog>,
  world: ScriptingWorld,
  planRun: number,
): Promise<void> {
  TestBed.inject(ScriptingDialogsService).openWrite(AUDIOBOOK_PROJECT_ID);
  await flush(dialog);
  const expected = world.language.translate('common.countChapters', { count: planRun });
  await eventually(dialog, () =>
    expect(text(dialog, 'scripting-write-plan-run')).toContain(expected),
  );
  await eventually(dialog, () =>
    expect((find(dialog, 'scripting-write-range-to') as HTMLInputElement).value).toBe('3'),
  );
}

async function chooseScope(dialog: ComponentFixture<ScriptingWriteDialog>, mode: string) {
  const option = all(dialog, 'scripting-write-scope').find((item) => item.dataset['mode'] === mode);
  option?.querySelector<HTMLInputElement>('input')?.click();
  await flush(dialog);
}

function activeScope(dialog: ComponentFixture<ScriptingWriteDialog>): string | undefined {
  return all(dialog, 'scripting-write-scope').find((item) => item.classList.contains('is-on'))
    ?.dataset['mode'];
}

function startRequest(world: ScriptingWorld): Record<string, unknown> {
  return world.ipc.lastArgs('pipeline_start') as Record<string, unknown>;
}

function requestedChapters(world: ScriptingWorld): string[] {
  return (startRequest(world)['tasks'] as TaskRequest[]).map((task) => task.chapterId);
}

async function setRange(
  dialog: ComponentFixture<ScriptingWriteDialog>,
  from: string,
  to: string,
): Promise<void> {
  await chooseScope(dialog, 'range');
  await type(dialog, 'scripting-write-range-from', from);
  await commit(dialog, 'scripting-write-range-from');
  await type(dialog, 'scripting-write-range-to', to);
  await commit(dialog, 'scripting-write-range-to');
}

async function startWriting(dialog: ComponentFixture<ScriptingWriteDialog>): Promise<void> {
  await press(dialog, 'scripting-write-start');
  await eventually(dialog, () => expect(find(dialog, 'scripting-write-panel')).toBeNull());
}

describe('ScriptingWriteDialog', () => {
  it('stays closed until a write is requested', async () => {
    const dialog = await mount(createScriptingWorld());

    expect(find(dialog, 'scripting-write-panel')).toBeNull();
  });

  it('plans every chapter that has no script yet', async () => {
    const world = createScriptingWorld();
    const dialog = await mount(world);

    await open(dialog, world, 3);

    expect(activeScope(dialog)).toBe('missing');
    expect(text(dialog, 'scripting-write-plan-keep')).toBe('—');
    expect(text(dialog, 'scripting-write-plan-words')).toBe('600');
    expect(text(dialog, 'scripting-write-start')).toContain('(3)');
    expect(find(dialog, 'scripting-write-overwrite')).toBeNull();
    expect(find(dialog, 'scripting-write-plan-busy')).toBeNull();
    expect(text(dialog, 'scripting-write-source')).toContain(PROJECT_NAME);
  });

  it('starts the pipeline for the planned chapters and closes', async () => {
    const world = createScriptingWorld();
    const dialog = await mount(world);
    await open(dialog, world, 3);

    await startWriting(dialog);

    expect(startRequest(world)).toMatchObject({
      kind: 'script',
      projectId: AUDIOBOOK_PROJECT_ID,
      tasks: [1, 2, 3].map((seq) => ({ chapterId: chapterIdOf(seq), label: `Chapter ${seq}` })),
      params: { narration: 'cast', heading: true, pause: true, maxAttempts: 2 },
    });
    expect(lastToast(world.toasts)).toMatchObject({
      message: world.language.translate('scripting.write.started', { count: 3 }),
      tone: 'success',
    });
    expect(TestBed.inject(ScriptingDialogsService).write()).toBeNull();
  });

  it('sends the narration, attempts and block options that were chosen', async () => {
    const world = createScriptingWorld();
    const dialog = await mount(world);
    await open(dialog, world, 3);

    await choose(
      dialog,
      'scripting-write-narration-options',
      world.language.translate('scripting.write.narration.narrator'),
    );
    await choose(dialog, 'scripting-write-attempts-options', '3');
    await press(dialog, 'scripting-write-heading');
    await press(dialog, 'scripting-write-pause');
    await startWriting(dialog);

    expect(startRequest(world)['params']).toEqual({
      narration: 'narrator',
      heading: false,
      pause: false,
      maxAttempts: 3,
    });
  });

  it('writes only the chapters of the range that was typed', async () => {
    const world = createScriptingWorld();
    const dialog = await mount(world);
    await open(dialog, world, 3);

    await setRange(dialog, '2', '2');

    expect(activeScope(dialog)).toBe('range');
    expect(text(dialog, 'scripting-write-plan-run')).toContain(
      world.language.translate('common.countChapters', { count: 1 }),
    );
    await startWriting(dialog);
    expect(requestedChapters(world)).toEqual([chapterIdOf(2)]);
  });

  it('keeps the range inside the chapters of the novel', async () => {
    const world = createScriptingWorld();
    const dialog = await mount(world);
    await open(dialog, world, 3);
    await chooseScope(dialog, 'range');

    await type(dialog, 'scripting-write-range-to', '9');
    await commit(dialog, 'scripting-write-range-to');

    expect((find(dialog, 'scripting-write-range-to') as HTMLInputElement).value).toBe('3');
    await type(dialog, 'scripting-write-range-from', '0');
    await commit(dialog, 'scripting-write-range-from');
    expect((find(dialog, 'scripting-write-range-from') as HTMLInputElement).value).toBe('1');
  });

  it('keeps written chapters unless overwriting is ticked', async () => {
    const world = createScriptingWorld({ script: writtenChapters([1]) });
    const dialog = await mount(world);
    await open(dialog, world, 2);
    expect(text(dialog, 'scripting-write-plan-keep')).toBe('—');

    await chooseScope(dialog, 'all');

    expect(text(dialog, 'scripting-write-plan-keep')).toBe(
      world.language.translate('scripting.write.sum.keep.count', { count: 1, range: '1' }),
    );
    expect(text(dialog, 'scripting-write-plan-run')).toContain(
      world.language.translate('common.countChapters', { count: 2 }),
    );

    await press(dialog, 'scripting-write-overwrite');

    expect(text(dialog, 'scripting-write-plan-keep')).toBe('—');
    expect(text(dialog, 'scripting-write-plan-run')).toContain(
      world.language.translate('common.countChapters', { count: 3 }),
    );
    await startWriting(dialog);
    expect(requestedChapters(world)).toEqual([1, 2, 3].map(chapterIdOf));
  });

  it('has nothing to start when every chapter already has a script', async () => {
    const world = createScriptingWorld({ script: writtenChapters([1, 2, 3]) });
    const dialog = await mount(world);
    TestBed.inject(ScriptingDialogsService).openWrite(AUDIOBOOK_PROJECT_ID);
    await flush(dialog);
    await eventually(dialog, () =>
      expect(text(dialog, 'scripting-write-plan-keep')).toBe(
        world.language.translate('scripting.write.sum.keep.count', { count: 3, range: '1–3' }),
      ),
    );

    expect(activeScope(dialog)).toBe('range');
    expect(text(dialog, 'scripting-write-plan-run')).toBe(
      world.language.translate('novel.translation.run.sum.none'),
    );
    expect(isDisabled(dialog, 'scripting-write-start')).toBe(true);

    await press(dialog, 'scripting-write-overwrite');

    expect(isDisabled(dialog, 'scripting-write-start')).toBe(false);
  });

  it('warns about chapters that are already being written', async () => {
    const world = createScriptingWorld();
    const dialog = await mount(world);
    await open(dialog, world, 3);
    await setRange(dialog, '2', '2');
    await startWriting(dialog);

    await open(dialog, world, 2);
    await chooseScope(dialog, 'all');

    expect(text(dialog, 'scripting-write-plan-busy')).toBe(
      world.language.translate('scripting.write.warn.busy', { count: 1, range: '2' }),
    );
    expect(text(dialog, 'scripting-write-plan-run')).toContain(
      world.language.translate('common.countChapters', { count: 2 }),
    );
    await startWriting(dialog);
    expect(requestedChapters(world)).toEqual([chapterIdOf(1), chapterIdOf(3)]);
  });

  it('reports a pipeline that finished', async () => {
    const world = createScriptingWorld();
    const dialog = await mount(world);
    await open(dialog, world, 3);
    await startWriting(dialog);

    world.ipc.emit({ type: 'finished', pipeline: finishedSnapshot('completed', 0) });

    await eventually(dialog, () =>
      expect(lastToast(world.toasts)).toMatchObject({
        message: world.language.translate('scripting.write.done', { name: PROJECT_NAME }),
        tone: 'success',
      }),
    );
  });

  it('reports the chapters that failed', async () => {
    const world = createScriptingWorld();
    const dialog = await mount(world);
    await open(dialog, world, 3);
    await startWriting(dialog);

    world.ipc.emit({ type: 'finished', pipeline: finishedSnapshot('completed', 1) });

    await eventually(dialog, () =>
      expect(lastToast(world.toasts)).toMatchObject({
        message: world.language.translate('scripting.write.failed', {
          name: PROJECT_NAME,
          count: 1,
        }),
        tone: 'warning',
      }),
    );
  });

  it('reports a pipeline that was cancelled', async () => {
    const world = createScriptingWorld();
    const dialog = await mount(world);
    await open(dialog, world, 3);
    await startWriting(dialog);

    world.ipc.emit({ type: 'finished', pipeline: finishedSnapshot('cancelled', 0) });

    await eventually(dialog, () =>
      expect(lastToast(world.toasts)).toMatchObject({
        message: world.language.translate('scripting.write.cancelled', { name: PROJECT_NAME }),
        tone: 'info',
      }),
    );
  });

  it('stays open and says why when the pipeline cannot start', async () => {
    const world = createScriptingWorld();
    const dialog = await mount(world);
    world.ipc.fail('pipeline_start', { code: 'io', detail: 'the agent is not installed' });
    await open(dialog, world, 3);

    await press(dialog, 'scripting-write-start');

    await eventually(dialog, () =>
      expect(lastToast(world.toasts)).toMatchObject({
        message: world.language.translate('common.errorGeneric', {
          detail: 'the agent is not installed',
        }),
        tone: 'danger',
      }),
    );
    expect(find(dialog, 'scripting-write-panel')).not.toBeNull();
    expect(isDisabled(dialog, 'scripting-write-start')).toBe(false);
  });

  it('closes without starting when cancelled', async () => {
    const world = createScriptingWorld();
    const dialog = await mount(world);
    await open(dialog, world, 3);

    await press(dialog, 'scripting-write-cancel');

    expect(find(dialog, 'scripting-write-panel')).toBeNull();
    expect(world.ipc.called('pipeline_start')).toBe(0);
  });
});
