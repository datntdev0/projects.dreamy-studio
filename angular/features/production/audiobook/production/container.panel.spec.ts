import { ComponentFixture, TestBed } from '@angular/core/testing';
import { moduleTabId, projectTabId } from '@layout/layout.models';
import { TabsService } from '@layout/tabs.service';
import { AudioRecord } from '@services/models/audiobook.models';
import { ScriptBlock, ScriptUnit } from '@services/models/scripting.models';
import { ScriptingContextService } from '@services/preproduction-scripting-context.service';
import { describe, expect, it } from 'vitest';

import {
  AUDIO_PIPELINE_ID,
  AUDIOBOOK_PROJECT_ID,
  audioRecord,
  audioSnapshot,
  audioSubtask,
  audioTask,
  bookOf,
  CHARACTER_VOICE_ID,
  createAudiobookWorld,
  NARRATOR_VOICE_ID,
  startedAudio,
  voicedBook,
} from '../../../../testing/audiobook-fixtures';
import { AudiobookWorld } from '../../../../testing/audiobook-fixtures';
import { deferred } from '../../../../testing/deferred';
import { all, eventually, find, flush, isDisabled, press, text } from '../../../../testing/dom';
import { enterWorkspace } from '../../../../testing/novel-fixtures';
import { audiobookScript, castMember, chapterIdOf } from '../../../../testing/scripting-fixtures';
import { chapterUnitWith, metaUnit, scriptBlock } from '../../../../testing/scripting-fixtures';
import { lastToast } from '../../../../testing/toasts';
import { AudiobookLabels } from '../audiobook.labels';
import { AudiobookService } from '../audiobook.service';
import { AudiobookProductionPanel } from './container.panel';

const CHAPTER_ONE = chapterIdOf(1);
const CHAPTER_TWO = chapterIdOf(2);
const PROJECT_NAME = 'Alpha Audiobook';

function chapterBlocks(): ScriptBlock[] {
  return [
    scriptBlock('B1', 'heading', 'Chapter one.'),
    scriptBlock('B2', 'narration', 'The rain stopped.'),
    scriptBlock('B3', 'pause', '', { ms: 1500 }),
    scriptBlock('B4', 'dialogue', 'Hello there.', { who: 'spk1' }),
  ];
}

function scriptOf(units: ScriptUnit[]) {
  const script = audiobookScript(units, 9);
  script.cast = [castMember('spk1', 'Lin', 0)];
  return script;
}

function writtenScript() {
  return scriptOf([chapterUnitWith(1, chapterBlocks())]);
}

function narrated(text: string, partial: Partial<AudioRecord> = {}): AudioRecord {
  return audioRecord({ text, speaker: 'narr', voice: NARRATOR_VOICE_ID, ...partial });
}

function spoken(partial: Partial<AudioRecord> = {}): AudioRecord {
  return audioRecord({
    text: 'Hello there.',
    speaker: 'spk1',
    voice: CHARACTER_VOICE_ID,
    ...partial,
  });
}

function generatedBook() {
  return voicedBook({
    [CHAPTER_ONE]: {
      B1: narrated('Chapter one.'),
      B2: narrated('The rain stopped.'),
      B4: spoken(),
    },
  });
}

async function mount(projectId = AUDIOBOOK_PROJECT_ID): Promise<ComponentFixture<unknown>> {
  await enterWorkspace();
  const panel = TestBed.createComponent(AudiobookProductionPanel);
  panel.componentRef.setInput('projectId', projectId);
  await flush(panel);
  await eventually(panel, () => expect(find(panel, 'ab-root')).not.toBeNull());
  return panel;
}

function rowIds(panel: ComponentFixture<unknown>): string[] {
  const rows = find(panel, 'ab-list')?.querySelectorAll<HTMLElement>(
    '[data-testid^="ab-seg-"],[data-testid^="ab-gap-"]',
  );
  return Array.from(rows ?? []).map((row) => row.getAttribute('data-testid') ?? '');
}

function inSegment(panel: ComponentFixture<unknown>, blockId: string, testId: string): string {
  const element = find(panel, `ab-seg-${blockId}`)?.querySelector(`[data-testid="${testId}"]`);
  return (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function reasonsOf(panel: ComponentFixture<unknown>, blockId: string): string[] {
  const tags = find(panel, `ab-seg-${blockId}`)?.querySelectorAll(
    '[data-testid^="audiobook-segment-reason-"]',
  );
  return Array.from(tags ?? []).map((tag) =>
    (tag.getAttribute('data-testid') ?? '').replace('audiobook-segment-reason-', ''),
  );
}

function stateOf(panel: ComponentFixture<unknown>, blockId: string): string | null {
  return find(panel, `audiobook-segment-state-${blockId}`)?.getAttribute('title') ?? null;
}

function stateLabel(world: AudiobookWorld, state: string): string {
  return world.language.translate(`audiobook.state.${state}` as 'audiobook.state.done');
}

describe('AudiobookProductionPanel', () => {
  it('sends a chapter without a script to Scripting', async () => {
    createAudiobookWorld();
    const panel = await mount();

    await eventually(panel, () => expect(find(panel, 'ab-empty-script-btn')).not.toBeNull());
    await press(panel, 'ab-empty-script-btn');

    const tabs = TestBed.inject(TabsService);
    expect(tabs.activeId()).toBe(moduleTabId(AUDIOBOOK_PROJECT_ID, 'scripting'));
    expect(TestBed.inject(ScriptingContextService).viewOf(AUDIOBOOK_PROJECT_ID).unit).toBe(
      CHAPTER_ONE,
    );
  });

  it('explains that a chapter without blocks has nothing to voice', async () => {
    const world = createAudiobookWorld({ script: scriptOf([chapterUnitWith(1, [])]) });
    const panel = await mount();

    await eventually(panel, () => expect(find(panel, 'audiobook-empty')).not.toBeNull());
    expect(text(panel, 'audiobook-empty')).toContain(
      world.language.translate('audiobook.editor.empty.blank.title'),
    );
    expect(find(panel, 'ab-empty-script-btn')).toBeNull();
  });

  it('says whether a chapter that only has a summary has audio', async () => {
    const book = bookOf({}, {});
    book.units[CHAPTER_ONE] = { audio: {}, meta: 'stale' };
    const world = createAudiobookWorld({ script: scriptOf([metaUnit(1, 24, 1500)]), book });
    const panel = await mount();

    await eventually(panel, () => expect(find(panel, 'audiobook-empty')).not.toBeNull());
    expect(text(panel, 'audiobook-empty')).toContain(
      world.language.translate('audiobook.editor.empty.meta.stale'),
    );
    expect(text(panel, `ab-unit-${CHAPTER_ONE}`)).toContain(
      world.language.translate('audiobook.unit.stale'),
    );
  });

  it('lists the segments and the pauses in script order', async () => {
    createAudiobookWorld({ script: writtenScript(), book: voicedBook() });
    const panel = await mount();

    await eventually(panel, () => expect(find(panel, 'ab-seg-B1')).not.toBeNull());
    expect(rowIds(panel)).toEqual(['ab-seg-B1', 'ab-seg-B2', 'ab-gap-B3', 'ab-seg-B4']);
    expect(inSegment(panel, 'B4', 'audiobook-segment-text')).toBe('Hello there.');
    expect(inSegment(panel, 'B4', 'audiobook-segment-speaker')).toBe('Lin');
    expect(inSegment(panel, 'B4', 'audiobook-segment-voice')).toBe('Nam Minh');
    expect(inSegment(panel, 'B2', 'audiobook-segment-speaker')).toBe('Narrator');
    expect(inSegment(panel, 'B2', 'audiobook-segment-voice')).toBe('Hoai My');
  });

  it('shows the length of the pauses between segments', async () => {
    const world = createAudiobookWorld({ script: writtenScript(), book: voicedBook() });
    const panel = await mount();

    await eventually(panel, () => expect(find(panel, 'ab-gap-B3')).not.toBeNull());
    expect(text(panel, 'ab-gap-B3')).toBe(
      world.language.translate('audiobook.editor.gap', { seconds: '1.5' }),
    );
  });

  it('tells which segments are generated, outdated or still missing', async () => {
    const book = voicedBook({
      [CHAPTER_ONE]: {
        B1: narrated('Chapter one.'),
        B2: narrated('The rain has stopped.', { speed: 1.25 }),
        B4: spoken({ speaker: 'spk2', voice: NARRATOR_VOICE_ID, paren: 'whispers' }),
      },
    });
    const world = createAudiobookWorld({ script: writtenScript(), book });
    const panel = await mount();

    await eventually(panel, () => expect(find(panel, 'ab-seg-B1')).not.toBeNull());
    expect(stateOf(panel, 'B1')).toBe(stateLabel(world, 'done'));
    expect(stateOf(panel, 'B2')).toBe(stateLabel(world, 'stale'));
    expect(stateOf(panel, 'B4')).toBe(stateLabel(world, 'stale'));
    expect(reasonsOf(panel, 'B1')).toEqual([]);
    expect(reasonsOf(panel, 'B2')).toEqual(['text', 'speed']);
    expect(reasonsOf(panel, 'B4')).toEqual(['speaker', 'voice', 'tone']);
    expect(text(panel, 'audiobook-segment-reason-text')).toBe(
      world.language.translate('audiobook.reason.text'),
    );
  });

  it('shows how long a generated segment is and leaves the others blank', async () => {
    const book = voicedBook({ [CHAPTER_ONE]: { B1: narrated('Chapter one.') } });
    createAudiobookWorld({ script: writtenScript(), book });
    const panel = await mount();
    const labels = TestBed.inject(AudiobookLabels);

    await eventually(panel, () => expect(find(panel, 'ab-seg-B1')).not.toBeNull());
    expect(inSegment(panel, 'B1', 'audiobook-segment-duration')).toBe(labels.duration(2));
    expect(inSegment(panel, 'B2', 'audiobook-segment-duration')).toBe('—');
  });

  it('announces how many segments changed since their audio was generated', async () => {
    const book = voicedBook({
      [CHAPTER_ONE]: {
        B1: narrated('Chapter one.'),
        B2: narrated('The rain has stopped.'),
        B4: spoken({ text: 'Hi.' }),
      },
    });
    const world = createAudiobookWorld({ script: writtenScript(), book });
    const panel = await mount();

    await eventually(panel, () => expect(find(panel, 'ab-ban-changed')).not.toBeNull());
    expect(text(panel, 'ab-ban-changed')).toBe(
      world.language.translate('audiobook.editor.ban.changed', { count: 2 }),
    );
  });

  it('shows no warning when every segment is up to date', async () => {
    createAudiobookWorld({ script: writtenScript(), book: generatedBook() });
    const panel = await mount();

    await eventually(panel, () => expect(find(panel, 'ab-seg-B1')).not.toBeNull());
    expect(find(panel, 'ab-ban-changed')).toBeNull();
    expect(find(panel, 'audiobook-segment-why')).toBeNull();
  });

  it('warns that a speaker without a voice cannot be generated', async () => {
    const world = createAudiobookWorld({ script: writtenScript(), book: bookOf() });
    const panel = await mount();

    await eventually(panel, () => expect(find(panel, 'ab-seg-B2')).not.toBeNull());
    expect(reasonsOf(panel, 'B2')).toEqual(['noVoice']);
    expect(inSegment(panel, 'B2', 'audiobook-segment-voice')).toBe(
      world.language.translate('audiobook.editor.seg.noVoice'),
    );

    await press(panel, 'ab-regen-B2');

    expect(world.ipc.called('production_audiobook_segment_generate')).toBe(0);
    expect(stateOf(panel, 'B2')).toBe(stateLabel(world, 'none'));
  });

  it('summarises every chapter in the rail and opens the first unfinished one', async () => {
    const world = createAudiobookWorld({
      script: scriptOf([
        chapterUnitWith(1, [
          scriptBlock('B1', 'heading', 'Chapter one.'),
          scriptBlock('B2', 'narration', 'The rain stopped.'),
        ]),
        chapterUnitWith(2, [scriptBlock('B5', 'narration', 'Morning came.')]),
      ]),
      book: voicedBook({
        [CHAPTER_ONE]: { B1: narrated('Chapter one.'), B2: narrated('The rain stopped.') },
        [CHAPTER_TWO]: { B5: narrated('Dawn came.') },
      }),
    });
    const panel = await mount();

    await eventually(panel, () => expect(find(panel, 'ab-seg-B5')).not.toBeNull());
    expect(rowIds(panel)).toEqual(['ab-seg-B5']);
    expect(text(panel, `ab-unit-${CHAPTER_ONE}`)).toContain('2/2');
    expect(all(panel, 'audiobook-rail-mark').map((mark) => mark.getAttribute('title'))).toEqual([
      world.language.translate('audiobook.unit.done'),
      world.language.translate('audiobook.unit.stale'),
    ]);
    expect(text(panel, 'ab-rail-count')).toBe(
      world.language.translate('common.doneTotalDone', { done: 1, total: 3 }),
    );
  });

  it('shows the segments of the chapter picked in the rail', async () => {
    createAudiobookWorld({
      script: scriptOf([
        chapterUnitWith(1, [scriptBlock('B1', 'heading', 'Chapter one.')]),
        chapterUnitWith(2, [scriptBlock('B5', 'narration', 'Morning came.')]),
      ]),
      book: voicedBook({ [CHAPTER_ONE]: { B1: narrated('Chapter one.') } }),
    });
    const panel = await mount();
    await eventually(panel, () => expect(find(panel, 'ab-seg-B5')).not.toBeNull());

    await press(panel, `ab-unit-${CHAPTER_ONE}`);

    expect(rowIds(panel)).toEqual(['ab-seg-B1']);
  });

  it('opens the block in Scripting when a segment is edited', async () => {
    createAudiobookWorld({ script: writtenScript(), book: generatedBook() });
    const panel = await mount();
    await eventually(panel, () => expect(find(panel, 'ab-edit-B2')).not.toBeNull());

    await press(panel, 'ab-edit-B2');

    expect(TestBed.inject(TabsService).activeId()).toBe(
      moduleTabId(AUDIOBOOK_PROJECT_ID, 'scripting'),
    );
    expect(TestBed.inject(ScriptingContextService).viewOf(AUDIOBOOK_PROJECT_ID)).toMatchObject({
      unit: CHAPTER_ONE,
      goto: 'B2',
    });
  });

  it('regenerates one segment and blocks it while it is generating', async () => {
    const world = createAudiobookWorld({ script: writtenScript(), book: voicedBook() });
    const gate = deferred<AudioRecord>();
    world.ipc.on('production_audiobook_segment_generate', () => gate.promise);
    const panel = await mount();
    await eventually(panel, () => expect(find(panel, 'ab-regen-B2')).not.toBeNull());
    const refreshed = world.ipc.called('project_modules');

    await press(panel, 'ab-regen-B2');

    await eventually(panel, () =>
      expect(stateOf(panel, 'B2')).toBe(stateLabel(world, 'generating')),
    );
    expect(isDisabled(panel, 'ab-regen-B2')).toBe(true);
    expect(isDisabled(panel, 'ab-regen-B4')).toBe(false);
    gate.resolve(narrated('The rain stopped.'));
    await eventually(panel, () => expect(stateOf(panel, 'B2')).toBe(stateLabel(world, 'done')));
    expect(world.ipc.lastArgs('production_audiobook_segment_generate')).toEqual({
      projectId: AUDIOBOOK_PROJECT_ID,
      unitId: CHAPTER_ONE,
      blockId: 'B2',
      request: {
        text: 'The rain stopped.',
        speaker: 'narr',
        voice: NARRATOR_VOICE_ID,
        speed: 1,
        paren: '',
      },
    });
    expect(isDisabled(panel, 'ab-regen-B2')).toBe(false);
    await eventually(panel, () =>
      expect(world.ipc.called('project_modules')).toBeGreaterThan(refreshed),
    );
  });

  it('keeps the old audio and says why when a segment cannot be generated', async () => {
    const world = createAudiobookWorld({ script: writtenScript(), book: generatedBook() });
    world.audiobook.generationError = 'the voice engine is offline';
    const panel = await mount();
    await eventually(panel, () => expect(find(panel, 'ab-regen-B2')).not.toBeNull());

    await press(panel, 'ab-regen-B2');

    await eventually(panel, () =>
      expect(lastToast(world.toasts)).toMatchObject({
        message: world.language.translate('audiobook.toast.segmentFailed', {
          reason: 'the voice engine is offline',
        }),
        tone: 'danger',
      }),
    );
    expect(stateOf(panel, 'B2')).toBe(stateLabel(world, 'done'));
    expect(isDisabled(panel, 'ab-regen-B2')).toBe(false);
  });

  it('follows a running pipeline until every segment is generated', async () => {
    const world = createAudiobookWorld({ script: writtenScript(), book: voicedBook() });
    world.ipc.on('pipeline_start', startedAudio);
    const panel = await mount();
    await eventually(panel, () => expect(find(panel, 'ab-seg-B1')).not.toBeNull());

    await TestBed.inject(AudiobookService).generate(AUDIOBOOK_PROJECT_ID, [CHAPTER_ONE]);

    await eventually(panel, () =>
      expect(stateOf(panel, 'B1')).toBe(stateLabel(world, 'generating')),
    );
    expect(stateOf(panel, 'B2')).toBe(stateLabel(world, 'queued'));
    expect(isDisabled(panel, 'ab-regen-B2')).toBe(true);
    world.audiobook.store(CHAPTER_ONE, 'B1', narrated('Chapter one.'));
    world.ipc.emit({
      type: 'task',
      pipelineId: AUDIO_PIPELINE_ID,
      task: audioTask(1, 'running', [
        audioSubtask('B1', 'completed'),
        audioSubtask('B2', 'running'),
        audioSubtask('B4', 'queued'),
      ]),
    });
    await eventually(panel, () => expect(stateOf(panel, 'B1')).toBe(stateLabel(world, 'done')));
    expect(world.ipc.lastArgs('production_audiobook_unit_get')).toEqual({
      projectId: AUDIOBOOK_PROJECT_ID,
      unitId: CHAPTER_ONE,
    });
    expect(stateOf(panel, 'B2')).toBe(stateLabel(world, 'generating'));
    world.audiobook.store(CHAPTER_ONE, 'B2', narrated('The rain stopped.'));
    world.audiobook.store(CHAPTER_ONE, 'B4', spoken());
    world.ipc.emit({
      type: 'finished',
      pipeline: audioSnapshot('completed', [
        audioTask(1, 'completed', [
          audioSubtask('B1', 'completed'),
          audioSubtask('B2', 'completed'),
          audioSubtask('B4', 'completed'),
        ]),
      ]),
    });
    await eventually(panel, () => expect(stateOf(panel, 'B4')).toBe(stateLabel(world, 'done')));
    expect(isDisabled(panel, 'ab-regen-B4')).toBe(false);
    expect(lastToast(world.toasts)).toMatchObject({
      message: world.language.translate('audiobook.dialog.generate.done', { name: PROJECT_NAME }),
      tone: 'success',
    });
  });

  it('has nothing to listen to before any audio exists', async () => {
    createAudiobookWorld({ script: writtenScript(), book: voicedBook() });
    const panel = await mount();

    await eventually(panel, () => expect(find(panel, 'ab-play-all-btn')).not.toBeNull());
    expect(isDisabled(panel, 'ab-play-all-btn')).toBe(true);
    expect(isDisabled(panel, 'ab-play-B1')).toBe(true);
    expect(find(panel, 'audiobook-listen-meta')).toBeNull();
    expect(find(panel, 'ab-player')).toBeNull();
  });

  it('summarises how much of the chapter can be listened to', async () => {
    const world = createAudiobookWorld({ script: writtenScript(), book: generatedBook() });
    const panel = await mount();
    const labels = TestBed.inject(AudiobookLabels);

    await eventually(panel, () => expect(find(panel, 'audiobook-listen-meta')).not.toBeNull());
    expect(text(panel, 'audiobook-listen-meta')).toBe(
      world.language.translate('audiobook.editor.listen.meta', {
        generated: 3,
        segments: 3,
        time: labels.duration(6 + 2 * 0.6 + 0.8 + 1.5),
      }),
    );
    expect(isDisabled(panel, 'ab-play-all-btn')).toBe(false);
  });

  it('plays one segment and closes the player when it ends', async () => {
    const world = createAudiobookWorld({ script: writtenScript(), book: generatedBook() });
    const panel = await mount();
    const labels = TestBed.inject(AudiobookLabels);
    await eventually(panel, () => expect(isDisabled(panel, 'ab-play-B1')).toBe(false));

    await press(panel, 'ab-play-B1');

    await eventually(panel, () => expect(world.audio.played).toHaveLength(1));
    expect(world.ipc.lastArgs('production_audiobook_segment_audio')).toEqual({
      projectId: AUDIOBOOK_PROJECT_ID,
      unitId: CHAPTER_ONE,
      blockId: 'B1',
    });
    await eventually(panel, () => expect(find(panel, 'ab-player')).not.toBeNull());
    expect(text(panel, 'ab-pl-title')).toContain('Chapter one.');
    expect(find(panel, 'ab-seg-B1')?.classList.contains('is-playing')).toBe(true);
    world.audio.tick(1);
    await eventually(panel, () =>
      expect(text(panel, 'audiobook-player-time')).toBe(
        `${labels.duration(1)} / ${labels.duration(2)}`,
      ),
    );
    world.audio.finish();
    await eventually(panel, () => expect(find(panel, 'ab-player')).toBeNull());
    expect(find(panel, 'ab-seg-B1')?.classList.contains('is-playing')).toBe(false);
  });

  it('plays the whole chapter segment by segment, pauses included', async () => {
    const world = createAudiobookWorld({ script: writtenScript(), book: generatedBook() });
    const panel = await mount();
    await eventually(panel, () => expect(isDisabled(panel, 'ab-play-all-btn')).toBe(false));

    await press(panel, 'ab-play-all-btn');
    await eventually(panel, () => expect(world.audio.played).toHaveLength(1));
    expect(text(panel, 'ab-pl-title')).toContain('Chapter one.');

    world.audio.finish();
    await eventually(panel, () => expect(world.audio.played).toHaveLength(2));
    expect(text(panel, 'ab-pl-title')).toContain('The rain stopped.');

    world.audio.finish();
    await eventually(panel, () => expect(world.audio.played).toHaveLength(3));
    expect(text(panel, 'ab-pl-title')).toBe(world.language.translate('audiobook.player.pauses'));
    expect(world.ipc.called('production_audiobook_segment_audio')).toBe(2);

    world.audio.finish();
    await eventually(panel, () => expect(world.audio.played).toHaveLength(4));
    expect(text(panel, 'ab-pl-title')).toContain('Hello there.');
    expect(
      world.ipc.argsOf('production_audiobook_segment_audio').map((args) => args?.['blockId']),
    ).toEqual(['B1', 'B2', 'B4']);

    world.audio.finish();
    await eventually(panel, () => expect(find(panel, 'ab-player')).toBeNull());
  });

  it('pauses, resumes and stops the playback', async () => {
    const world = createAudiobookWorld({ script: writtenScript(), book: generatedBook() });
    const panel = await mount();
    await eventually(panel, () => expect(isDisabled(panel, 'ab-play-all-btn')).toBe(false));
    await press(panel, 'ab-play-all-btn');
    await eventually(panel, () => expect(find(panel, 'ab-player')).not.toBeNull());

    await press(panel, 'ab-play-all-btn');
    expect(world.audio.paused).toBe(1);

    await press(panel, 'ab-pl-toggle');
    expect(world.audio.resumed).toBe(1);

    const stopped = world.audio.stopped;
    await press(panel, 'ab-pl-stop');
    expect(world.audio.stopped).toBeGreaterThan(stopped);
    expect(find(panel, 'ab-player')).toBeNull();
  });

  it('goes back to the project from the toolbar', async () => {
    createAudiobookWorld({ script: writtenScript(), book: voicedBook() });
    const panel = await mount();

    await press(panel, 'ab-back-btn');

    expect(TestBed.inject(TabsService).activeId()).toBe(projectTabId(AUDIOBOOK_PROJECT_ID));
  });
});
