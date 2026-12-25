import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BackendContextService } from '@services/backend-context.service';
import { IntegrationContextService } from '@services/integration-context.service';
import { TtsModel } from '@services/models/backend.models';
import { CloudAccount, DEFAULT_CLOUD_ACCOUNTS } from '@services/models/integration.models';
import { describe, expect, it } from 'vitest';

import { eventually, find, flush, isDisabled, pick, press, type } from '../../../testing/dom';
import {
  choose,
  createLibraryWorld,
  enterLibrary,
  libraryVoice,
} from '../../../testing/library-fixtures';
import {
  LibraryWorld,
  optionDisabled,
  optionLabel,
  segmentDisabled,
} from '../../../testing/library-fixtures';
import { librarySound } from '../../../testing/library-fixtures';
import { LibraryDialogsService } from '../library.dialogs.service';
import { LibraryVoiceDialog } from './voice.dialog';

const LOCAL_ENGINE = 'vieneu-turbo';

const NOT_INSTALLED_ENGINE = 'xtts';

const EDGE_ENGINE = 'edge-read-aloud';

const EDGE_PRESET = 'vi-VN-HoaiMyNeural';

const SUBMIT = 'library-voice-dialog-submit';

const ENGINE = 'library-voice-dialog-engine';

const SOURCE = 'library-voice-dialog-source';

const NAME = 'library-voice-dialog-name';

function ttsModel(id: string, state: TtsModel['state']): TtsModel {
  return {
    id,
    name: id.toUpperCase(),
    state,
    receivedBytes: 0,
    totalBytes: 0,
    error: '',
    source: 'huggingface',
    languages: ['vi'],
    cloning: true,
    gpuRecommended: false,
    sources: ['preset', 'clone'],
    presets: [
      { id: 'hoai-my', name: 'Hoài My', gender: 'female', region: 'north', style: 'natural' },
      { id: 'nam-minh', name: 'Nam Minh', gender: 'male', region: 'north', style: 'natural' },
    ],
    license: 'mit',
    commercialUse: true,
    version: '',
    installedVersion: '',
  };
}

function createWorld(models: TtsModel[] = defaultModels()): LibraryWorld {
  const world = createLibraryWorld();
  world.ipc
    .reply('library_voice_create', libraryVoice())
    .reply('library_sound_list', [librarySound()]);
  TestBed.inject(BackendContextService).localModels.set(models);
  return world;
}

function defaultModels(): TtsModel[] {
  return [ttsModel(LOCAL_ENGINE, 'installed'), ttsModel(NOT_INSTALLED_ENGINE, 'none')];
}

function disconnected(account: CloudAccount): CloudAccount {
  return { ...account, connected: false };
}

function disconnectCloud(): void {
  const accounts = DEFAULT_CLOUD_ACCOUNTS.map(disconnected);
  TestBed.inject(IntegrationContextService).cloudAccounts.set(accounts);
}

async function open(): Promise<ComponentFixture<LibraryVoiceDialog>> {
  const fixture = TestBed.createComponent(LibraryVoiceDialog);
  await enterLibrary([fixture]);
  TestBed.inject(LibraryDialogsService).openCreateVoice();
  await flush(fixture);
  await eventually(fixture, () =>
    expect(find(fixture, 'library-voice-dialog-panel')).not.toBeNull(),
  );
  return fixture;
}

async function closedAfterSubmit(fixture: ComponentFixture<LibraryVoiceDialog>): Promise<void> {
  await press(fixture, SUBMIT);
  await eventually(fixture, () => expect(find(fixture, 'library-voice-dialog-panel')).toBeNull());
}

describe('LibraryVoiceDialog', () => {
  it('creates a preset voice on the local engine', async () => {
    const world = createWorld();
    const fixture = await open();

    await type(fixture, NAME, ' Narrator ');
    await closedAfterSubmit(fixture);

    expect(world.ipc.lastArgs('library_voice_create')).toEqual({
      input: {
        name: 'Narrator',
        engine: LOCAL_ENGINE,
        engineKind: 'local',
        source: 'preset',
        language: 'vi',
        gender: 'female',
        preset: 'hoai-my',
        reference: null,
        referenceText: '',
      },
    });
  });

  it('creates a preset voice on a cloud engine that only offers presets', async () => {
    const world = createWorld();
    const fixture = await open();
    const clone = world.language.translate('library.voice.source.clone');
    expect(segmentDisabled(fixture, SOURCE, clone)).toBe(false);

    await pick(fixture, ENGINE, EDGE_ENGINE);
    await type(fixture, NAME, 'Edge voice');
    expect(segmentDisabled(fixture, SOURCE, clone)).toBe(true);
    await closedAfterSubmit(fixture);

    expect(world.ipc.lastArgs('library_voice_create')).toEqual({
      input: {
        name: 'Edge voice',
        engine: EDGE_ENGINE,
        engineKind: 'cloud',
        source: 'preset',
        language: 'vi',
        gender: 'female',
        preset: EDGE_PRESET,
        reference: null,
        referenceText: '',
      },
    });
  });

  it('does not allow an engine that is not installed or not connected', async () => {
    const world = createWorld();
    const fixture = await open();
    const translate = world.language.translate.bind(world.language);

    expect(optionDisabled(fixture, ENGINE, NOT_INSTALLED_ENGINE)).toBe(true);
    expect(optionLabel(fixture, ENGINE, NOT_INSTALLED_ENGINE)).toBe(
      translate('library.voice.engine.notInstalled', { name: 'XTTS' }),
    );
    expect(optionDisabled(fixture, ENGINE, 'elevenlabs')).toBe(true);
    expect(optionLabel(fixture, ENGINE, 'elevenlabs')).toBe(
      translate('library.voice.engine.notConnected', { name: 'ElevenLabs' }),
    );
    expect(optionDisabled(fixture, ENGINE, LOCAL_ENGINE)).toBe(false);
    expect(optionDisabled(fixture, ENGINE, EDGE_ENGINE)).toBe(false);
  });

  it('blocks the whole dialog when no engine is ready', async () => {
    createWorld([ttsModel(NOT_INSTALLED_ENGINE, 'none')]);
    disconnectCloud();
    const fixture = await open();

    expect(find(fixture, 'library-voice-dialog-notice')).not.toBeNull();
    expect(isDisabled(fixture, ENGINE)).toBe(true);
    await type(fixture, NAME, 'Narrator');
    expect(isDisabled(fixture, SUBMIT)).toBe(true);
  });

  it('needs a reference sound and the consent to create a cloned voice', async () => {
    const world = createWorld();
    const fixture = await open();

    await type(fixture, NAME, 'Cloned');
    await choose(fixture, SOURCE, world.language.translate('library.voice.source.clone'));
    expect(isDisabled(fixture, SUBMIT)).toBe(true);

    await press(fixture, 'library-voice-dialog-consent');
    expect(isDisabled(fixture, SUBMIT)).toBe(true);

    await eventually(fixture, () =>
      expect(find(fixture, 'library-voice-dialog-sound')).not.toBeNull(),
    );
    await pick(fixture, 'library-voice-dialog-sound', '1');
    expect(isDisabled(fixture, SUBMIT)).toBe(false);

    await press(fixture, 'library-voice-dialog-consent');
    expect(isDisabled(fixture, SUBMIT)).toBe(true);
    await press(fixture, 'library-voice-dialog-consent');
    await closedAfterSubmit(fixture);

    expect(world.ipc.lastArgs('library_voice_create')).toEqual({
      input: {
        name: 'Cloned',
        engine: LOCAL_ENGINE,
        engineKind: 'local',
        source: 'clone',
        language: 'vi',
        gender: 'female',
        preset: null,
        reference: { kind: 'sound', soundId: 1 },
        referenceText: '',
      },
    });
  });

  it('enables Create only when the draft is valid', async () => {
    const world = createWorld();
    const fixture = await open();
    expect(isDisabled(fixture, SUBMIT)).toBe(true);

    await type(fixture, NAME, '   ');
    expect(isDisabled(fixture, SUBMIT)).toBe(true);

    await type(fixture, NAME, 'Narrator');
    expect(isDisabled(fixture, SUBMIT)).toBe(false);

    await type(fixture, NAME, '');
    expect(isDisabled(fixture, SUBMIT)).toBe(true);
    await press(fixture, SUBMIT);
    expect(world.ipc.called('library_voice_create')).toBe(0);
  });
});
