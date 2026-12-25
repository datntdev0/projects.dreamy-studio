import { TestBed } from '@angular/core/testing';
import {
  AUDIOBOOK_AUDIO,
  AudiobookAudioOutput,
} from '@features/production/audiobook/audiobook.player.service';
import { BackendContextService } from '@services/backend-context.service';
import { IntegrationContextService } from '@services/integration-context.service';
import { Audiobook, AudioRecord, UnitAudio } from '@services/models/audiobook.models';
import { SegmentRequest } from '@services/models/audiobook.models';
import { TtsModel } from '@services/models/backend.models';
import { CloudAccount } from '@services/models/integration.models';
import { LibraryVoice } from '@services/models/library.models';
import { PipelineSnapshot, PipelineStatus } from '@services/models/pipeline.models';
import { PipelineSubtask, PipelineTask, TaskRequest } from '@services/models/pipeline.models';
import { TaskStatus } from '@services/models/pipeline.models';
import { Script } from '@services/models/scripting.models';
import { silenceWav } from '@shared/audio/wav';
import { DesktopIpcError } from '@shared/desktop/desktop-ipc-error';

import { FakeIpc } from './fake-ipc';
import { libraryVoice } from './library-fixtures';
import { pipelineTask } from './pipelines';
import { chapterIdOf, createScriptingWorld, scriptSnapshot } from './scripting-fixtures';
import { AUDIOBOOK_PROJECT_ID, ScriptingWorld } from './scripting-fixtures';

type Args = Record<string, unknown> | undefined;

export { AUDIOBOOK_PROJECT_ID };

export const AUDIO_PIPELINE_ID = 31;

export const NARRATOR_VOICE_ID = 11;

export const CHARACTER_VOICE_ID = 12;

export const UNINSTALLED_VOICE_ID = 13;

export const EDGE_VOICE_ID = 14;

export const PAID_VOICE_ID = 15;

export const READY_ENGINE = 'vieneu-turbo';

export const MISSING_ENGINE = 'kokoro';

export const EDGE_ENGINE = 'edge-read-aloud';

export const PAID_ENGINE = 'elevenlabs';

export const SEGMENT_SECONDS = 2;

const RECORD_STAMP = '2026-12-02T10:00:00Z';

const SEGMENT_AUDIO_SECONDS = 0.5;

export interface AudiobookWorld extends ScriptingWorld {
  audio: FakeAudio;
  audiobook: FakeAudiobook;
}

export interface AudiobookWorldOptions {
  analyzed?: number[];
  book?: Audiobook | null;
  script?: Script | null;
  voices?: LibraryVoice[];
}

interface PlayCall {
  data: ArrayBuffer;
  ended: () => void;
  progress: ((seconds: number) => void) | undefined;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function failure(command: string, code: string, detail: string): DesktopIpcError {
  return new DesktopIpcError(command, { code, detail });
}

function ttsModel(id: string, state: TtsModel['state']): TtsModel {
  return {
    id,
    name: id === READY_ENGINE ? 'VieNeu Turbo' : 'Kokoro',
    source: 'local',
    languages: ['vi', 'en'],
    cloning: false,
    gpuRecommended: false,
    sources: ['preset'],
    presets: [],
    license: 'MIT',
    commercialUse: true,
    version: '',
    installedVersion: '',
    state,
    receivedBytes: 0,
    totalBytes: 0,
    error: '',
  };
}

function cloudAccount(id: string, name: string, connected: boolean): CloudAccount {
  return {
    id,
    name,
    site: `${id}.example`,
    services: ['speech'],
    requiresKey: id === PAID_ENGINE,
    connected,
    keyHint: '',
    status: 'none',
    error: '',
    checkedAt: '',
  };
}

export class FakeAudio implements AudiobookAudioOutput {
  readonly played: PlayCall[] = [];
  paused = 0;
  resumed = 0;
  stopped = 0;
  durationMs = SEGMENT_SECONDS * 1000;

  async play(
    data: ArrayBuffer,
    ended: () => void,
    progress?: (seconds: number) => void,
  ): Promise<number> {
    this.played.push({ data, ended, progress });
    return this.durationMs;
  }

  pause(): void {
    this.paused += 1;
  }

  async resume(): Promise<void> {
    this.resumed += 1;
  }

  stop(): void {
    this.stopped += 1;
  }

  tick(seconds: number): void {
    this.played.at(-1)?.progress?.(seconds);
  }

  finish(): void {
    this.played.at(-1)?.ended();
  }
}

export class FakeAudiobook {
  book: Audiobook | null;
  generationError: string | null = null;
  private clock = 0;

  constructor(
    readonly ipc: FakeIpc,
    seed: Audiobook | null,
  ) {
    this.book = seed ? clone(seed) : null;
    this.register();
  }

  recordOf(unitId: string, blockId: string): AudioRecord | undefined {
    return this.book?.units[unitId]?.audio[blockId];
  }

  store(unitId: string, blockId: string, record: AudioRecord): void {
    const book = this.ensureBook();
    const unit = book.units[unitId] ?? { audio: {}, meta: null };
    book.units[unitId] = { ...unit, audio: { ...unit.audio, [blockId]: record } };
  }

  private get(): Audiobook | null {
    return this.book ? clone(this.book) : null;
  }

  private ensureBook(): Audiobook {
    this.book ??= { voices: {}, units: {} };
    return this.book;
  }

  private configSave(args: Args): void {
    const config = args?.['config'] as { voices: Audiobook['voices'] };
    this.ensureBook().voices = clone(config.voices);
  }

  private unitGet(args: Args): UnitAudio {
    const unit = this.book?.units[String(args?.['unitId'])];
    return unit ? clone(unit) : { audio: {}, meta: null };
  }

  private segmentGenerate(args: Args): AudioRecord {
    if (this.generationError !== null) {
      throw failure(
        'production_audiobook_segment_generate',
        'backend_failed',
        this.generationError,
      );
    }
    const request = args?.['request'] as SegmentRequest;
    this.clock += 1;
    const record: AudioRecord = {
      text: request.text,
      speaker: request.speaker,
      voice: request.voice,
      speed: request.speed,
      paren: request.paren,
      dur: SEGMENT_SECONDS,
      at: new Date(Date.UTC(2026, 11, 3, 10, 0, this.clock)).toISOString(),
    };
    this.store(String(args?.['unitId']), String(args?.['blockId']), record);
    return clone(record);
  }

  private audioBytes(): ArrayBuffer {
    return silenceWav(SEGMENT_AUDIO_SECONDS);
  }

  private remove(): null {
    this.book = null;
    return null;
  }

  private register(): void {
    this.ipc
      .on('production_audiobook_get', this.get.bind(this))
      .on('production_audiobook_delete', this.remove.bind(this))
      .on('production_audiobook_config_save', this.configSave.bind(this))
      .on('production_audiobook_unit_get', this.unitGet.bind(this))
      .on('production_audiobook_segment_generate', this.segmentGenerate.bind(this))
      .on('production_audiobook_segment_audio', this.audioBytes.bind(this))
      .on('production_audiobook_voice_preview', this.audioBytes.bind(this));
  }
}

export function audioRecord(partial: Partial<AudioRecord> = {}): AudioRecord {
  return {
    text: '',
    speaker: null,
    voice: NARRATOR_VOICE_ID,
    speed: 1,
    paren: '',
    dur: SEGMENT_SECONDS,
    at: RECORD_STAMP,
    ...partial,
  };
}

export function bookOf(
  units: Record<string, Record<string, AudioRecord>> = {},
  voices: Audiobook['voices'] = {},
): Audiobook {
  const entries = Object.entries(units).map(([id, audio]): [string, UnitAudio] => [
    id,
    { audio, meta: null },
  ]);
  return { voices, units: Object.fromEntries(entries) };
}

export function voicedBook(units: Record<string, Record<string, AudioRecord>> = {}): Audiobook {
  return bookOf(units, {
    narr: { voice: NARRATOR_VOICE_ID, speed: 1 },
    spk1: { voice: CHARACTER_VOICE_ID, speed: 1 },
  });
}

export function defaultVoices(): LibraryVoice[] {
  return [
    libraryVoice({ id: NARRATOR_VOICE_ID, name: 'Hoai My', engine: READY_ENGINE }),
    libraryVoice({ id: CHARACTER_VOICE_ID, name: 'Nam Minh', engine: READY_ENGINE }),
    libraryVoice({ id: UNINSTALLED_VOICE_ID, name: 'Offline Voice', engine: MISSING_ENGINE }),
    libraryVoice({
      id: EDGE_VOICE_ID,
      name: 'Edge Voice',
      engine: EDGE_ENGINE,
      engineKind: 'cloud',
    }),
    libraryVoice({
      id: PAID_VOICE_ID,
      name: 'Paid Voice',
      engine: PAID_ENGINE,
      engineKind: 'cloud',
    }),
  ];
}

export function audioSubtask(id: string, status: TaskStatus, error = ''): PipelineSubtask {
  return {
    id,
    label: id,
    status,
    phase: null,
    error,
    checks: [],
    attempts: 1,
    startedAt: null,
    finishedAt: null,
  };
}

export function audioTask(
  seq: number,
  status: TaskStatus,
  subtasks: PipelineSubtask[],
  error = '',
): PipelineTask {
  return { ...pipelineTask(status, 0, chapterIdOf(seq)), id: seq, subtasks, error };
}

export function startedAudio(args: Args): PipelineSnapshot {
  const tasks = (args?.['tasks'] as TaskRequest[]).map((task, index) => ({
    ...pipelineTask('running', 0, task.chapterId),
    id: index + 1,
    subtasks: (task.subtasks ?? []).map((subtask, order) =>
      audioSubtask(subtask.id, order === 0 ? 'running' : 'queued'),
    ),
  }));
  return audioSnapshot('running', tasks);
}

export function audioSnapshot(
  status: PipelineStatus,
  tasks: PipelineTask[],
  partial: Partial<PipelineSnapshot> = {},
): PipelineSnapshot {
  return scriptSnapshot(AUDIOBOOK_PROJECT_ID, status, tasks, {
    id: AUDIO_PIPELINE_ID,
    kind: 'audio',
    ...partial,
  });
}

export function createAudiobookWorld(options: AudiobookWorldOptions = {}): AudiobookWorld {
  const audio = new FakeAudio();
  TestBed.configureTestingModule({ providers: [{ provide: AUDIOBOOK_AUDIO, useValue: audio }] });
  const world = createScriptingWorld({ analyzed: options.analyzed, script: options.script });
  const audiobook = new FakeAudiobook(world.ipc, options.book ?? null);
  world.ipc.reply('library_voice_list', options.voices ?? defaultVoices());
  TestBed.inject(BackendContextService).localModels.set([
    ttsModel(READY_ENGINE, 'installed'),
    ttsModel(MISSING_ENGINE, 'none'),
  ]);
  TestBed.inject(IntegrationContextService).cloudAccounts.set([
    cloudAccount(EDGE_ENGINE, 'Microsoft Edge Read Aloud', true),
    cloudAccount(PAID_ENGINE, 'ElevenLabs', true),
  ]);
  supportScrolling();
  return { ...world, audio, audiobook };
}

function supportScrolling(): void {
  if (typeof Element.prototype.scrollIntoView !== 'function') {
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      value: () => undefined,
    });
  }
}
