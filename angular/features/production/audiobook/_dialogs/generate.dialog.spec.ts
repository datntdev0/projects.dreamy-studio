import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AudioRecord } from '@services/models/audiobook.models';
import { PipelineSnapshot, SubtaskRequest, TaskRequest } from '@services/models/pipeline.models';
import { ScriptUnit } from '@services/models/scripting.models';
import { rangeText } from '@shared/utils/format';
import { describe, expect, it } from 'vitest';

import {
  AUDIOBOOK_PROJECT_ID,
  audioRecord,
  audioSnapshot,
  audioSubtask,
  audioTask,
  bookOf,
  CHARACTER_VOICE_ID,
  createAudiobookWorld,
  EDGE_ENGINE,
  EDGE_VOICE_ID,
  NARRATOR_VOICE_ID,
  PAID_ENGINE,
  PAID_VOICE_ID,
  startedAudio,
  voicedBook,
} from '../../../../testing/audiobook-fixtures';
import { AudiobookWorld } from '../../../../testing/audiobook-fixtures';
import { all, commit, eventually, find, flush, isDisabled } from '../../../../testing/dom';
import { press, text, type } from '../../../../testing/dom';
import { enterWorkspace } from '../../../../testing/novel-fixtures';
import { audiobookScript, castMember, chapterIdOf } from '../../../../testing/scripting-fixtures';
import { chapterUnitWith, scriptBlock } from '../../../../testing/scripting-fixtures';
import { lastToast } from '../../../../testing/toasts';
import { AudiobookDialogsService } from '../audiobook.dialogs.service';
import { AudiobookLabels } from '../audiobook.labels';
import { AudiobookGenerateDialog } from './generate.dialog';

const PROJECT_NAME = 'Alpha Audiobook';
const CHAPTER_ONE = chapterIdOf(1);
const CHAPTER_TWO = chapterIdOf(2);
const CHAPTER_THREE = chapterIdOf(3);
const LONG_TEXT = 'a'.repeat(1000);

function units(): ScriptUnit[] {
  return [
    chapterUnitWith(1, [
      scriptBlock('B1', 'heading', 'Chapter one.'),
      scriptBlock('B2', 'narration', 'The rain stopped.'),
    ]),
    chapterUnitWith(2, [
      scriptBlock('B3', 'narration', 'The lamp flickered.'),
      scriptBlock('B4', 'dialogue', 'Hello there.', { who: 'spk1' }),
    ]),
    chapterUnitWith(3, [scriptBlock('B5', 'narration', 'Morning came.')]),
  ];
}

function scriptOf(list: ScriptUnit[] = units()) {
  const script = audiobookScript(list, 9);
  script.cast = [castMember('spk1', 'Lin', 0)];
  return script;
}

function narrated(text: string, partial: Partial<AudioRecord> = {}): AudioRecord {
  return audioRecord({ text, speaker: 'narr', voice: NARRATOR_VOICE_ID, ...partial });
}

function partlyGenerated() {
  return voicedBook({
    [CHAPTER_ONE]: { B1: narrated('Chapter one.'), B2: narrated('The rain stopped.') },
    [CHAPTER_TWO]: { B3: narrated('The lamp has flickered.') },
  });
}

async function mount(world: AudiobookWorld): Promise<ComponentFixture<AudiobookGenerateDialog>> {
  world.ipc.on('pipeline_start', startedAudio);
  await enterWorkspace();
  const dialog = TestBed.createComponent(AudiobookGenerateDialog);
  await flush(dialog);
  return dialog;
}

async function open(dialog: ComponentFixture<AudiobookGenerateDialog>): Promise<void> {
  await TestBed.inject(AudiobookDialogsService).openGenerate(AUDIOBOOK_PROJECT_ID);
  await flush(dialog);
  await eventually(dialog, () => expect(find(dialog, 'ab-gen-modal')).not.toBeNull());
}

async function setUp(world: AudiobookWorld) {
  const dialog = await mount(world);
  await open(dialog);
  return dialog;
}

async function chooseMode(dialog: ComponentFixture<AudiobookGenerateDialog>, mode: string) {
  const option = all(dialog, 'ab-gen-mode').find((item) => item.dataset['mode'] === mode);
  option?.querySelector<HTMLInputElement>('input')?.click();
  await flush(dialog);
}

function activeMode(dialog: ComponentFixture<AudiobookGenerateDialog>): string | undefined {
  return all(dialog, 'ab-gen-mode').find((item) => item.classList.contains('is-on'))?.dataset[
    'mode'
  ];
}

async function setRange(
  dialog: ComponentFixture<AudiobookGenerateDialog>,
  from: string,
  to: string,
): Promise<void> {
  await type(dialog, 'ab-gen-range-from', from);
  await commit(dialog, 'ab-gen-range-from');
  await type(dialog, 'ab-gen-range-to', to);
  await commit(dialog, 'ab-gen-range-to');
}

async function toggleOverwrite(dialog: ComponentFixture<AudiobookGenerateDialog>): Promise<void> {
  (find(dialog, 'ab-gen-overwrite') as HTMLInputElement).click();
  await flush(dialog);
}

async function generate(dialog: ComponentFixture<AudiobookGenerateDialog>): Promise<void> {
  await press(dialog, 'ab-gen-go-btn');
  await eventually(dialog, () => expect(find(dialog, 'ab-gen-modal')).toBeNull());
}

function goText(dialog: ComponentFixture<AudiobookGenerateDialog>): string {
  return text(dialog, 'ab-gen-go-btn');
}

function startRequest(world: AudiobookWorld): Record<string, unknown> {
  return world.ipc.lastArgs('pipeline_start') as Record<string, unknown>;
}

function startedTasks(world: AudiobookWorld): TaskRequest[] {
  return startRequest(world)['tasks'] as TaskRequest[];
}

function subtaskIds(task: TaskRequest): string[] {
  return (task.subtasks ?? []).map((subtask: SubtaskRequest) => subtask.id);
}

function finished(status: 'completed' | 'cancelled', failed: number): PipelineSnapshot {
  const outcome = failed > 0 ? 'failed' : 'completed';
  return audioSnapshot(
    status,
    [audioTask(2, outcome, [audioSubtask('B3', outcome, failed > 0 ? 'engine offline' : '')])],
    { failed },
  );
}

describe('AudiobookGenerateDialog', () => {
  it('stays closed until generation is requested', async () => {
    const dialog = await mount(createAudiobookWorld({ script: scriptOf(), book: voicedBook() }));

    expect(find(dialog, 'ab-gen-modal')).toBeNull();
  });

  it('plans the chapter that still has outdated and missing segments', async () => {
    const world = createAudiobookWorld({ script: scriptOf(), book: partlyGenerated() });
    const dialog = await setUp(world);
    const labels = TestBed.inject(AudiobookLabels);

    expect(activeMode(dialog)).toBe('range');
    expect((find(dialog, 'ab-gen-range-from') as HTMLInputElement).value).toBe('2');
    expect((find(dialog, 'ab-gen-range-to') as HTMLInputElement).value).toBe('2');
    expect(goText(dialog)).toBe(
      world.language.translate('audiobook.dialog.generate.go', { count: 2 }),
    );
    expect(text(dialog, 'audiobook-generate-intro')).toBe(
      world.language.translate('audiobook.dialog.generate.introRegen', {
        count: world.language.translate('audiobook.dialog.generate.count', { count: 2 }),
        regen: 1,
      }),
    );
    expect(text(dialog, 'ab-gen-group-local')).toContain(labels.count(31));
    expect(text(dialog, 'audiobook-generate-estimate-text')).toContain(
      world.language.translate('audiobook.dialog.generate.noCost'),
    );
    expect(find(dialog, 'ab-gen-overwrite-warn')).toBeNull();
    expect(isDisabled(dialog, 'ab-gen-go-btn')).toBe(false);
  });

  it('offers the chapters that still need audio', async () => {
    const world = createAudiobookWorld({ script: scriptOf(), book: partlyGenerated() });
    const dialog = await setUp(world);

    await chooseMode(dialog, 'missing');

    expect(activeMode(dialog)).toBe('missing');
    expect(text(dialog, 'ab-gen-modes')).toContain(
      world.language.translate('audiobook.dialog.generate.mode.missing.count', {
        count: 2,
        range: rangeText([2, 3]),
      }),
    );
    expect(goText(dialog)).toBe(
      world.language.translate('audiobook.dialog.generate.go', { count: 3 }),
    );
    expect(find(dialog, 'ab-gen-overwrite')).toBeNull();
  });

  it('says every chapter has audio when none is missing', async () => {
    const book = voicedBook({
      [CHAPTER_ONE]: { B1: narrated('Chapter one.'), B2: narrated('The rain stopped.') },
    });
    const world = createAudiobookWorld({
      script: scriptOf(units().slice(0, 1)),
      book,
    });
    const dialog = await setUp(world);

    expect(activeMode(dialog)).toBe('range');
    await chooseMode(dialog, 'missing');

    expect(text(dialog, 'ab-gen-modes')).toContain(
      world.language.translate('audiobook.dialog.generate.mode.missing.none'),
    );
    expect(find(dialog, 'ab-gen-nothing')).toBeNull();
    expect(isDisabled(dialog, 'ab-gen-go-btn')).toBe(true);
  });

  it('covers the range of chapters that was typed', async () => {
    const world = createAudiobookWorld({ script: scriptOf(), book: partlyGenerated() });
    const dialog = await setUp(world);

    await setRange(dialog, '1', '3');

    expect(goText(dialog)).toBe(
      world.language.translate('audiobook.dialog.generate.go', { count: 3 }),
    );
    expect(activeMode(dialog)).toBe('range');
  });

  it('keeps the range inside the chapters of the book', async () => {
    const world = createAudiobookWorld({ script: scriptOf(), book: partlyGenerated() });
    const dialog = await setUp(world);

    await type(dialog, 'ab-gen-range-to', '9');
    await commit(dialog, 'ab-gen-range-to');
    expect((find(dialog, 'ab-gen-range-to') as HTMLInputElement).value).toBe('3');

    await type(dialog, 'ab-gen-range-from', '0');
    await commit(dialog, 'ab-gen-range-from');
    expect((find(dialog, 'ab-gen-range-from') as HTMLInputElement).value).toBe('1');
  });

  it('says nothing is left to generate in chapters that are complete', async () => {
    const world = createAudiobookWorld({ script: scriptOf(), book: partlyGenerated() });
    const dialog = await setUp(world);

    await setRange(dialog, '1', '1');

    expect(text(dialog, 'ab-gen-nothing')).toBe(
      world.language.translate('audiobook.dialog.generate.nothing'),
    );
    expect(isDisabled(dialog, 'ab-gen-go-btn')).toBe(true);
    expect(find(dialog, 'ab-gen-groups')).toBeNull();
  });

  it('generates complete chapters again only when overwriting is ticked', async () => {
    const world = createAudiobookWorld({ script: scriptOf(), book: partlyGenerated() });
    const dialog = await setUp(world);
    await setRange(dialog, '1', '1');

    await toggleOverwrite(dialog);

    expect(find(dialog, 'ab-gen-nothing')).toBeNull();
    expect(goText(dialog)).toBe(
      world.language.translate('audiobook.dialog.generate.go', { count: 2 }),
    );
    expect(text(dialog, 'ab-gen-overwrite-warn')).toBe(
      world.language.translate('audiobook.dialog.generate.warnOverwrite', { count: 2 }),
    );
    expect(text(dialog, 'audiobook-generate-intro')).toBe(
      world.language.translate('audiobook.dialog.generate.introOverwrite', {
        count: world.language.translate('audiobook.dialog.generate.count', { count: 2 }),
      }),
    );
  });

  it('plans every segment of every chapter when all is chosen with overwriting', async () => {
    const world = createAudiobookWorld({ script: scriptOf(), book: partlyGenerated() });
    const dialog = await setUp(world);

    await chooseMode(dialog, 'all');
    await toggleOverwrite(dialog);

    expect(text(dialog, 'ab-gen-modes')).toContain(
      world.language.translate('audiobook.dialog.generate.mode.all.count', { count: 3 }),
    );
    expect(goText(dialog)).toBe(
      world.language.translate('audiobook.dialog.generate.go', { count: 5 }),
    );
    expect(text(dialog, 'ab-gen-overwrite-warn')).toBe(
      world.language.translate('audiobook.dialog.generate.warnOverwrite', { count: 2 }),
    );
  });

  it('drops the overwrite choice when only the missing audio is wanted', async () => {
    const world = createAudiobookWorld({ script: scriptOf(), book: partlyGenerated() });
    const dialog = await setUp(world);
    await chooseMode(dialog, 'all');
    await toggleOverwrite(dialog);

    await chooseMode(dialog, 'missing');
    expect(find(dialog, 'ab-gen-overwrite')).toBeNull();
    await chooseMode(dialog, 'all');

    expect((find(dialog, 'ab-gen-overwrite') as HTMLInputElement).checked).toBe(false);
    expect(find(dialog, 'ab-gen-overwrite-warn')).toBeNull();
  });

  it('groups the text by provider and prices the paid one', async () => {
    const world = createAudiobookWorld({
      script: scriptOf([
        chapterUnitWith(1, [
          scriptBlock('B1', 'narration', LONG_TEXT),
          scriptBlock('B2', 'dialogue', 'Hello there.', { who: 'spk1' }),
        ]),
      ]),
      book: bookOf(
        {},
        {
          narr: { voice: PAID_VOICE_ID, speed: 1 },
          spk1: { voice: EDGE_VOICE_ID, speed: 1 },
        },
      ),
    });
    const dialog = await setUp(world);
    const labels = TestBed.inject(AudiobookLabels);

    expect(find(dialog, 'ab-gen-group-local')).toBeNull();
    expect(text(dialog, `ab-gen-group-${PAID_ENGINE}`)).toContain(
      world.language.translate('audiobook.dialog.generate.cloudPaid', {
        name: 'ElevenLabs',
        cost: labels.money(0.016),
      }),
    );
    expect(text(dialog, `ab-gen-group-${EDGE_ENGINE}`)).toContain(
      world.language.translate('audiobook.dialog.generate.cloudFree', {
        name: 'Microsoft Edge Read Aloud',
        cost: labels.money(0),
      }),
    );
    expect(text(dialog, 'audiobook-generate-estimate-text')).toContain(labels.money(0.016));
  });

  it('starts the pipeline with the segments of the planned chapter', async () => {
    const world = createAudiobookWorld({ script: scriptOf(), book: partlyGenerated() });
    const dialog = await setUp(world);

    await generate(dialog);

    expect(startRequest(world)).toMatchObject({
      kind: 'audio',
      projectId: AUDIOBOOK_PROJECT_ID,
      tasks: [
        {
          chapterId: CHAPTER_TWO,
          subtasks: [
            { id: 'B3', label: 'Narrator · The lamp flickered.' },
            { id: 'B4', label: 'Lin · Hello there.' },
          ],
        },
      ],
      params: {
        requests: {
          B3: {
            text: 'The lamp flickered.',
            speaker: 'narr',
            voice: NARRATOR_VOICE_ID,
            speed: 1,
            paren: '',
          },
          B4: {
            text: 'Hello there.',
            speaker: 'spk1',
            voice: CHARACTER_VOICE_ID,
            speed: 1,
            paren: '',
          },
        },
      },
    });
    expect(lastToast(world.toasts)).toMatchObject({
      message: world.language.translate('audiobook.dialog.generate.started', {
        name: PROJECT_NAME,
      }),
      tone: 'info',
    });
    expect(TestBed.inject(AudiobookDialogsService).request()).toBeNull();
  });

  it('starts every chapter of the range with the chosen overwriting', async () => {
    const world = createAudiobookWorld({ script: scriptOf(), book: partlyGenerated() });
    const dialog = await setUp(world);
    await chooseMode(dialog, 'all');
    await toggleOverwrite(dialog);

    await generate(dialog);

    expect(startedTasks(world).map((task) => task.chapterId)).toEqual([
      CHAPTER_ONE,
      CHAPTER_TWO,
      CHAPTER_THREE,
    ]);
    expect(startedTasks(world).map(subtaskIds)).toEqual([['B1', 'B2'], ['B3', 'B4'], ['B5']]);
  });

  it('leaves out the blocks of a speaker that has no voice', async () => {
    const world = createAudiobookWorld({
      script: scriptOf(),
      book: bookOf({}, { narr: { voice: NARRATOR_VOICE_ID, speed: 1 } }),
    });
    const dialog = await setUp(world);

    await generate(dialog);

    expect(startedTasks(world).map(subtaskIds)).toEqual([['B1', 'B2']]);
    expect(Object.keys((startRequest(world)['params'] as { requests: object }).requests)).toEqual([
      'B1',
      'B2',
    ]);
  });

  it('starts nothing when no speaker has a voice', async () => {
    const world = createAudiobookWorld({ script: scriptOf(), book: bookOf() });
    const dialog = await setUp(world);

    await generate(dialog);

    expect(world.ipc.called('pipeline_start')).toBe(0);
  });

  it('does not start a chapter that is already generating', async () => {
    const world = createAudiobookWorld({ script: scriptOf(), book: partlyGenerated() });
    const dialog = await setUp(world);
    await generate(dialog);
    expect(world.ipc.called('pipeline_start')).toBe(1);

    await open(dialog);
    await generate(dialog);

    expect(world.ipc.called('pipeline_start')).toBe(1);
  });

  it('closes without starting anything when cancelled', async () => {
    const world = createAudiobookWorld({ script: scriptOf(), book: partlyGenerated() });
    const dialog = await setUp(world);

    await press(dialog, 'ab-gen-cancel-btn');

    expect(find(dialog, 'ab-gen-modal')).toBeNull();
    expect(world.ipc.called('pipeline_start')).toBe(0);
  });

  it('says why the pipeline could not start', async () => {
    const world = createAudiobookWorld({ script: scriptOf(), book: partlyGenerated() });
    const dialog = await setUp(world);
    world.ipc.fail('pipeline_start', { code: 'io', detail: 'the backend is not running' });

    await generate(dialog);

    await eventually(dialog, () =>
      expect(lastToast(world.toasts)).toMatchObject({
        message: world.language.translate('audiobook.toast.segmentFailed', {
          reason: 'the backend is not running',
        }),
        tone: 'danger',
      }),
    );
  });

  it('reports a pipeline that finished', async () => {
    const world = createAudiobookWorld({ script: scriptOf(), book: partlyGenerated() });
    const dialog = await setUp(world);
    await generate(dialog);

    world.ipc.emit({ type: 'finished', pipeline: finished('completed', 0) });

    await eventually(dialog, () =>
      expect(lastToast(world.toasts)).toMatchObject({
        message: world.language.translate('audiobook.dialog.generate.done', {
          name: PROJECT_NAME,
        }),
        tone: 'success',
      }),
    );
  });

  it('reports the segments that failed', async () => {
    const world = createAudiobookWorld({ script: scriptOf(), book: partlyGenerated() });
    const dialog = await setUp(world);
    await generate(dialog);

    world.ipc.emit({ type: 'finished', pipeline: finished('completed', 1) });

    await eventually(dialog, () =>
      expect(lastToast(world.toasts)).toMatchObject({
        message: world.language.translate('audiobook.dialog.generate.failed', {
          name: PROJECT_NAME,
          count: 1,
        }),
        tone: 'warning',
      }),
    );
  });

  it('reports a pipeline that was cancelled', async () => {
    const world = createAudiobookWorld({ script: scriptOf(), book: partlyGenerated() });
    const dialog = await setUp(world);
    await generate(dialog);

    world.ipc.emit({ type: 'finished', pipeline: finished('cancelled', 0) });

    await eventually(dialog, () =>
      expect(lastToast(world.toasts)).toMatchObject({
        message: world.language.translate('audiobook.dialog.generate.cancelled', {
          name: PROJECT_NAME,
        }),
        tone: 'info',
      }),
    );
  });

  it('shows why a segment failed while the pipeline keeps running', async () => {
    const world = createAudiobookWorld({ script: scriptOf(), book: partlyGenerated() });
    const dialog = await setUp(world);
    await generate(dialog);

    world.ipc.emit({
      type: 'task',
      pipelineId: audioSnapshot('running', []).id,
      task: audioTask(2, 'running', [
        audioSubtask('B3', 'failed', 'engine offline'),
        audioSubtask('B4', 'running'),
      ]),
    });

    await eventually(dialog, () =>
      expect(lastToast(world.toasts)).toMatchObject({
        message: world.language.translate('audiobook.toast.segmentFailed', {
          reason: 'engine offline',
        }),
        tone: 'danger',
      }),
    );
  });

  it('shows why a whole chapter failed when no segment is to blame', async () => {
    const world = createAudiobookWorld({ script: scriptOf(), book: partlyGenerated() });
    const dialog = await setUp(world);
    await generate(dialog);

    world.ipc.emit({
      type: 'task',
      pipelineId: audioSnapshot('running', []).id,
      task: audioTask(2, 'failed', [], 'the agent crashed'),
    });

    await eventually(dialog, () =>
      expect(lastToast(world.toasts)).toMatchObject({
        message: world.language.translate('audiobook.toast.segmentFailed', {
          reason: 'the agent crashed',
        }),
        tone: 'danger',
      }),
    );
  });

  it('reloads the audio of a chapter when one of its segments completes', async () => {
    const world = createAudiobookWorld({ script: scriptOf(), book: partlyGenerated() });
    const dialog = await setUp(world);
    await generate(dialog);

    world.ipc.emit({
      type: 'task',
      pipelineId: audioSnapshot('running', []).id,
      task: audioTask(2, 'running', [
        audioSubtask('B3', 'completed'),
        audioSubtask('B4', 'running'),
      ]),
    });

    await eventually(dialog, () =>
      expect(world.ipc.lastArgs('production_audiobook_unit_get')).toEqual({
        projectId: AUDIOBOOK_PROJECT_ID,
        unitId: CHAPTER_TWO,
      }),
    );
  });
});
