import { ComponentFixture, TestBed } from '@angular/core/testing';
import { moduleTabId } from '@layout/layout.models';
import { TabsService } from '@layout/tabs.service';
import { IntegrationContextService } from '@services/integration-context.service';
import { AudioRecord } from '@services/models/audiobook.models';
import { Script } from '@services/models/scripting.models';
import { describe, expect, it } from 'vitest';

import {
  AUDIOBOOK_PROJECT_ID,
  audioRecord,
  bookOf,
  CHARACTER_VOICE_ID,
  createAudiobookWorld,
  defaultVoices,
  EDGE_VOICE_ID,
  NARRATOR_VOICE_ID,
  PAID_ENGINE,
  PAID_VOICE_ID,
  UNINSTALLED_VOICE_ID,
  voicedBook,
} from '../../../../testing/audiobook-fixtures';
import { AudiobookWorld } from '../../../../testing/audiobook-fixtures';
import { all, commit, eventually, find, flush, isDisabled, pick } from '../../../../testing/dom';
import { press, text, type } from '../../../../testing/dom';
import { enterWorkspace } from '../../../../testing/novel-fixtures';
import { audiobookScript, castMember, chapterIdOf } from '../../../../testing/scripting-fixtures';
import { chapterUnitWith, scriptBlock } from '../../../../testing/scripting-fixtures';
import { lastToast } from '../../../../testing/toasts';
import { AudiobookProductionPanel } from './container.panel';
import { AudiobookProductionInspectorPanel } from './inspector.panel';

const CHAPTER_ONE = chapterIdOf(1);

interface Screen {
  editor: ComponentFixture<AudiobookProductionPanel>;
  panel: ComponentFixture<AudiobookProductionInspectorPanel>;
}

function castedScript(dialogue = 'spk1'): Script {
  const script = audiobookScript(
    [
      chapterUnitWith(1, [
        scriptBlock('B1', 'heading', 'Chapter one.'),
        scriptBlock('B2', 'narration', 'The rain stopped.'),
        scriptBlock('B4', 'dialogue', 'Hello there.', { who: dialogue }),
      ]),
    ],
    9,
  );
  script.cast = [castMember('spk1', 'Lin', 0), castMember('spk2', 'Wei', 1)];
  return script;
}

function narrated(text: string, partial: Partial<AudioRecord> = {}): AudioRecord {
  return audioRecord({ text, speaker: 'narr', voice: NARRATOR_VOICE_ID, ...partial });
}

async function mount(): Promise<Screen> {
  await enterWorkspace();
  const editor = TestBed.createComponent(AudiobookProductionPanel);
  editor.componentRef.setInput('projectId', AUDIOBOOK_PROJECT_ID);
  const panel = TestBed.createComponent(AudiobookProductionInspectorPanel);
  panel.componentRef.setInput('projectId', AUDIOBOOK_PROJECT_ID);
  await flush(editor);
  await flush(panel);
  await eventually(editor, () => expect(find(editor, 'ab-root')).not.toBeNull());
  await flush(panel);
  await eventually(panel, () => expect(find(panel, 'ab-spk-narr')).not.toBeNull());
  return { editor, panel };
}

function detail(screen: Screen, speakerId: string, testId: string): string {
  const element = find(screen.panel, `ab-spk-${speakerId}`)?.querySelector(
    `[data-testid="${testId}"]`,
  );
  return (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function statusOf(screen: Screen, speakerId: string): string {
  return detail(screen, speakerId, 'audiobook-inspector-voices-status');
}

function configSaves(world: AudiobookWorld): unknown[] {
  return world.ipc.argsOf('production_audiobook_config_save');
}

function savedVoices(world: AudiobookWorld): Record<string, unknown> {
  const last = world.ipc.lastArgs('production_audiobook_config_save');
  return (last?.['config'] as { voices: Record<string, unknown> }).voices;
}

function segmentState(screen: Screen, blockId: string): string | null {
  return find(screen.editor, `audiobook-segment-state-${blockId}`)?.getAttribute('title') ?? null;
}

describe('AudiobookProductionInspectorPanel', () => {
  it('lists the narrator and every character of the cast', async () => {
    createAudiobookWorld({ script: castedScript(), book: voicedBook() });
    const screen = await mount();

    expect(all(screen.panel, 'audiobook-inspector-voices-speaker')).toHaveLength(3);
    expect(find(screen.panel, 'audiobook-inspector-voices-narrator')).not.toBeNull();
    expect(text(screen.panel, 'ab-spk-name-spk1')).toBe('Lin');
    expect(text(screen.panel, 'ab-spk-name-spk2')).toBe('Wei');
  });

  it('counts the blocks each speaker reads', async () => {
    createAudiobookWorld({ script: castedScript(), book: voicedBook() });
    const screen = await mount();

    expect(detail(screen, 'narr', 'audiobook-inspector-voices-uses')).toContain('2');
    expect(detail(screen, 'spk1', 'audiobook-inspector-voices-uses')).toContain('1');
    expect(detail(screen, 'spk2', 'audiobook-inspector-voices-uses')).toContain('0');
  });

  it('tells which speakers are ready, without a voice, or unused', async () => {
    const world = createAudiobookWorld({
      script: castedScript(),
      book: bookOf({}, { narr: { voice: NARRATOR_VOICE_ID, speed: 1 } }),
    });
    const screen = await mount();

    expect(statusOf(screen, 'narr')).toBe(world.language.translate('common.ready'));
    expect(statusOf(screen, 'spk1')).toBe(
      world.language.translate('audiobook.voices.status.noVoice'),
    );
    expect(statusOf(screen, 'spk2')).toBe(
      world.language.translate('audiobook.voices.status.unused'),
    );
    expect(isDisabled(screen.panel, 'ab-spk-preview-spk1')).toBe(true);
  });

  it('flags a voice whose model is not installed', async () => {
    const world = createAudiobookWorld({
      script: castedScript(),
      book: bookOf({}, { spk1: { voice: UNINSTALLED_VOICE_ID, speed: 1 } }),
    });
    const screen = await mount();

    expect(statusOf(screen, 'spk1')).toBe(
      world.language.translate('audiobook.voices.status.modelRequired'),
    );
    const badge = find(screen.panel, 'ab-spk-spk1')?.querySelector('.badge');
    expect(badge?.getAttribute('title')).toBe(
      world.language.translate('audiobook.voice.issue.model', { engine: 'Kokoro' }),
    );
    expect(isDisabled(screen.panel, 'ab-spk-preview-spk1')).toBe(true);
  });

  it('flags a voice whose cloud account is not connected', async () => {
    const world = createAudiobookWorld({
      script: castedScript(),
      book: bookOf({}, { spk1: { voice: PAID_VOICE_ID, speed: 1 } }),
    });
    TestBed.inject(IntegrationContextService).cloudAccounts.update((accounts) =>
      accounts.map((account) =>
        account.id === PAID_ENGINE ? { ...account, connected: false } : account,
      ),
    );
    const screen = await mount();

    await eventually(screen.panel, () =>
      expect(statusOf(screen, 'spk1')).toBe(
        world.language.translate('audiobook.voices.status.notConnected'),
      ),
    );
    expect(isDisabled(screen.panel, 'ab-spk-preview-spk1')).toBe(true);
  });

  it('saves the voice picked for a speaker', async () => {
    const world = createAudiobookWorld({ script: castedScript(), book: voicedBook() });
    const screen = await mount();
    const refreshed = world.ipc.called('project_modules');

    await pick(screen.panel, 'ab-spk-voice-spk1', String(NARRATOR_VOICE_ID));

    await eventually(screen.panel, () => expect(configSaves(world)).toHaveLength(1));
    expect(world.ipc.lastArgs('production_audiobook_config_save')).toEqual({
      projectId: AUDIOBOOK_PROJECT_ID,
      config: {
        voices: {
          narr: { voice: NARRATOR_VOICE_ID, speed: 1 },
          spk1: { voice: NARRATOR_VOICE_ID, speed: 1 },
        },
      },
    });
    await eventually(screen.panel, () =>
      expect(world.ipc.called('project_modules')).toBeGreaterThan(refreshed),
    );
  });

  it('clears the voice of a speaker when none is chosen', async () => {
    const world = createAudiobookWorld({ script: castedScript(), book: voicedBook() });
    const screen = await mount();

    await pick(screen.panel, 'ab-spk-voice-spk1', '');

    await eventually(screen.panel, () => expect(configSaves(world)).toHaveLength(1));
    expect(savedVoices(world)['spk1']).toEqual({ voice: null, speed: 1 });
    expect(statusOf(screen, 'spk1')).toBe(
      world.language.translate('audiobook.voices.status.noVoice'),
    );
  });

  it('marks the generated segments of a speaker when its voice changes', async () => {
    const world = createAudiobookWorld({
      script: castedScript(),
      book: voicedBook({
        [CHAPTER_ONE]: {
          B1: narrated('Chapter one.'),
          B2: narrated('The rain stopped.'),
          B4: audioRecord({ text: 'Hello there.', speaker: 'spk1', voice: CHARACTER_VOICE_ID }),
        },
      }),
    });
    const screen = await mount();
    const done = world.language.translate('audiobook.state.done');
    const stale = world.language.translate('audiobook.state.stale');
    expect(segmentState(screen, 'B1')).toBe(done);

    await pick(screen.panel, 'ab-spk-voice-narr', String(CHARACTER_VOICE_ID));

    await eventually(screen.editor, () => expect(segmentState(screen, 'B1')).toBe(stale));
    expect(segmentState(screen, 'B2')).toBe(stale);
    expect(segmentState(screen, 'B4')).toBe(done);
    expect(text(screen.editor, 'ab-ban-changed')).toBe(
      world.language.translate('audiobook.editor.ban.changed', { count: 2 }),
    );
    expect(find(screen.editor, 'audiobook-segment-reason-voice')).not.toBeNull();
  });

  it('keeps the reading speed inside the supported range', async () => {
    const world = createAudiobookWorld({ script: castedScript(), book: voicedBook() });
    const screen = await mount();
    const speedOf = (): unknown => (savedVoices(world)['narr'] as { speed: number }).speed;
    const field = (): string => (find(screen.panel, 'ab-spk-speed-narr') as HTMLInputElement).value;
    const entries: [string, number][] = [
      ['1.23', 1.25],
      ['9', 1.5],
      ['0.1', 0.6],
      ['0', 1],
    ];

    for (const [typed, expected] of entries) {
      const before = configSaves(world).length;
      await type(screen.panel, 'ab-spk-speed-narr', typed);
      await commit(screen.panel, 'ab-spk-speed-narr');
      await eventually(screen.panel, () => expect(configSaves(world)).toHaveLength(before + 1));
      expect(speedOf()).toBe(expected);
      expect(field()).toBe(String(expected));
    }
  });

  it('marks the generated segments of a speaker when its speed changes', async () => {
    const world = createAudiobookWorld({
      script: castedScript(),
      book: voicedBook({ [CHAPTER_ONE]: { B2: narrated('The rain stopped.') } }),
    });
    const screen = await mount();

    await type(screen.panel, 'ab-spk-speed-narr', '1.2');
    await commit(screen.panel, 'ab-spk-speed-narr');

    await eventually(screen.editor, () =>
      expect(segmentState(screen, 'B2')).toBe(world.language.translate('audiobook.state.stale')),
    );
    expect(find(screen.editor, 'audiobook-segment-reason-speed')).not.toBeNull();
  });

  it('previews the voice of a speaker with a sample sentence', async () => {
    const world = createAudiobookWorld({ script: castedScript(), book: voicedBook() });
    const screen = await mount();

    await press(screen.panel, 'ab-spk-preview-narr');

    await eventually(screen.panel, () => expect(world.audio.played).toHaveLength(1));
    expect(world.ipc.lastArgs('production_audiobook_voice_preview')).toEqual({
      projectId: AUDIOBOOK_PROJECT_ID,
      voiceId: NARRATOR_VOICE_ID,
      speed: 1,
      text: 'The lamp keeper climbed the stairs as the tide rolled in.',
    });
    await eventually(screen.editor, () => expect(find(screen.editor, 'ab-player')).not.toBeNull());
    expect(text(screen.editor, 'ab-pl-title')).toBe(
      world.language.translate('audiobook.player.preview', {
        speaker: 'Narrator',
        voice: 'Hoai My',
      }),
    );
    expect(lastToast(world.toasts)).toBeUndefined();
  });

  it('previews with the sample text saved on the voice', async () => {
    const voices = defaultVoices().map((voice) =>
      voice.id === CHARACTER_VOICE_ID ? { ...voice, sampleText: 'Good evening.' } : voice,
    );
    const world = createAudiobookWorld({ script: castedScript(), book: voicedBook(), voices });
    const screen = await mount();

    await press(screen.panel, 'ab-spk-preview-spk1');

    await eventually(screen.panel, () =>
      expect(world.ipc.lastArgs('production_audiobook_voice_preview')).toMatchObject({
        voiceId: CHARACTER_VOICE_ID,
        text: 'Good evening.',
      }),
    );
  });

  it('warns when a voice preview cannot be played', async () => {
    const world = createAudiobookWorld({ script: castedScript(), book: voicedBook() });
    world.ipc.fail('production_audiobook_voice_preview', {
      code: 'backend_failed',
      detail: 'engine offline',
    });
    const screen = await mount();

    await press(screen.panel, 'ab-spk-preview-narr');

    await eventually(screen.panel, () =>
      expect(lastToast(world.toasts)).toMatchObject({
        message: world.language.translate('audiobook.voices.previewFailed'),
        tone: 'warning',
      }),
    );
    expect(world.audio.played).toHaveLength(0);
    expect(find(screen.editor, 'ab-player')).toBeNull();
    expect(isDisabled(screen.panel, 'ab-spk-preview-narr')).toBe(false);
  });

  it('warns that a cloud preview sends a sentence to the provider', async () => {
    const world = createAudiobookWorld({
      script: castedScript(),
      book: bookOf({}, { spk1: { voice: EDGE_VOICE_ID, speed: 1 } }),
    });
    const screen = await mount();

    await press(screen.panel, 'ab-spk-preview-spk1');

    await eventually(screen.panel, () =>
      expect(lastToast(world.toasts)).toMatchObject({
        message: world.language.translate('audiobook.voices.previewCloud', {
          engine: 'Microsoft Edge Read Aloud',
        }),
        tone: 'warning',
      }),
    );
    expect(world.audio.played).toHaveLength(1);
  });

  it('warns about dialogue that has no character and opens Scripting', async () => {
    const world = createAudiobookWorld({ script: castedScript('ghost'), book: voicedBook() });
    const screen = await mount();

    expect(text(screen.panel, 'audiobook-inspector-voices-lost')).toBe(
      world.language.translate('audiobook.voices.lost', { count: 1 }),
    );

    await press(screen.panel, 'ab-lost-go-btn');

    expect(TestBed.inject(TabsService).activeId()).toBe(
      moduleTabId(AUDIOBOOK_PROJECT_ID, 'scripting'),
    );
  });

  it('shows no warning when every dialogue belongs to a character', async () => {
    createAudiobookWorld({ script: castedScript(), book: voicedBook() });
    const screen = await mount();

    expect(find(screen.panel, 'ab-lost-ban')).toBeNull();
    expect(find(screen.panel, 'ab-lost-go-btn')).toBeNull();
  });
});
