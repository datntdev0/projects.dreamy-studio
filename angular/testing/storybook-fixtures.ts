import { ComponentFixture } from '@angular/core/testing';
import { ExporterMedia } from '@services/models/exporter.models';
import { PipelineSnapshot, PipelineStatus } from '@services/models/pipeline.models';
import { PipelineSubtask, PipelineTask } from '@services/models/pipeline.models';
import { TaskRequest, TaskStatus } from '@services/models/pipeline.models';
import { Storybook, StorybookBeat, StorybookBeatDraft } from '@services/models/storybook.models';
import { StorybookBlock, StorybookChapter } from '@services/models/storybook.models';
import { StorybookEntry, StorybookEntryKind } from '@services/models/storybook.models';
import { StorybookVariant } from '@services/models/storybook.models';
import { DesktopIpcError } from '@shared/desktop/desktop-ipc-error';
import { vi } from 'vitest';

import { Deferred, deferred } from './deferred';
import { all, commit, flush, type } from './dom';
import { FakeIpc } from './fake-ipc';
import { pipelineTask } from './pipelines';
import { AUDIOBOOK_PROJECT_ID, chapterIdOf, createScriptingWorld } from './scripting-fixtures';
import { ScriptingWorld, scriptSnapshot } from './scripting-fixtures';

type Args = Record<string, unknown> | undefined;

type Listener = () => void;

export { AUDIOBOOK_PROJECT_ID };

export const BEATS_PIPELINE_ID = 41;

export const IMAGES_PIPELINE_ID = 42;

export const LIN_ID = 'ent-lin';

export const WEI_ID = 'ent-wei';

export const HARBOR_ID = 'ent-harbor';

export const NARRATION_URL = 'blob:narration';

export const FIRST_IMAGE = 'images/s1/first.png';

export const SERVER_IMAGE_PREFIX = 'images/server';

export interface StorybookWorld extends ScriptingWorld {
  media: FakeNarration;
  storybook: FakeStorybook;
}

export interface StorybookWorldOptions {
  book?: Storybook;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function failure(command: string, code: string, detail: string): DesktopIpcError {
  return new DesktopIpcError(command, { code, detail });
}

function startOf(chapter: StorybookChapter, blockId: string): number {
  return chapter.blocks.find((block) => block.id === blockId)?.startMs ?? 0;
}

export class FakeHtmlAudio {
  static readonly instances: FakeHtmlAudio[] = [];

  currentTime = 0;
  duration = Number.NaN;
  paused = true;
  pauses = 0;
  plays = 0;
  private readonly listeners = new Map<string, Listener[]>();

  constructor(readonly src: string) {
    FakeHtmlAudio.instances.push(this);
  }

  static latest(): FakeHtmlAudio | undefined {
    return FakeHtmlAudio.instances.at(-1);
  }

  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  emit(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener();
    }
  }

  listening(type: string): number {
    return this.listeners.get(type)?.length ?? 0;
  }

  pause(): void {
    this.paused = true;
    this.pauses += 1;
  }

  async play(): Promise<void> {
    this.paused = false;
    this.plays += 1;
  }

  removeAttribute(): void {
    return;
  }

  removeEventListener(type: string, listener: Listener): void {
    const left = (this.listeners.get(type) ?? []).filter((item) => item !== listener);
    this.listeners.set(type, left);
  }
}

export class FakeNarration {
  url: string | null = NARRATION_URL;
  private gate: Promise<void> | null = null;

  constructor(private readonly ipc: FakeIpc) {
    FakeHtmlAudio.instances.length = 0;
    vi.stubGlobal('Audio', FakeHtmlAudio);
    this.ipc.on('postproduction_exporter_media_prepare', this.prepare.bind(this));
  }

  get audio(): FakeHtmlAudio | undefined {
    return FakeHtmlAudio.latest();
  }

  get created(): number {
    return FakeHtmlAudio.instances.length;
  }

  hold(): Deferred<void> {
    const pending = deferred<void>();
    this.gate = pending.promise;
    return pending;
  }

  private async prepare(args: Args): Promise<ExporterMedia> {
    await this.gate;
    return {
      id: String(args?.['mediaId']),
      kind: 'audio',
      source: 'audiobook',
      ref: '',
      name: 'Narration',
      group: '',
      unitId: null,
      durationMs: 0,
      width: null,
      height: null,
      thumb: null,
      url: this.url,
      peaks: null,
      frames: null,
      missing: false,
      hasAudio: false,
    };
  }
}

export class FakeStorybook {
  book: Storybook;
  private stamp = 0;

  constructor(
    readonly ipc: FakeIpc,
    seed: Storybook,
  ) {
    this.book = clone(seed);
    this.register();
  }

  chapterAt(seq: number): StorybookChapter {
    return this.require(chapterIdOf(seq));
  }

  pickNext(path: string | null): void {
    this.ipc.reply('production_storybook_pick', path);
  }

  private chapterIn(args: Args): StorybookChapter {
    const request = (args?.['request'] ?? args) as { chapterId: string };
    return this.require(request.chapterId);
  }

  private require(chapterId: string): StorybookChapter {
    const chapter = this.book.chapters.find((item) => item.id === chapterId);
    if (!chapter) {
      throw failure('production_storybook', 'invalid_input', `chapter ${chapterId} does not exist`);
    }
    return chapter;
  }

  private beatIn(chapter: StorybookChapter, args: Args): StorybookBeat {
    const request = (args?.['request'] ?? args) as { beatNo: number };
    const beat = chapter.beats.find((item) => item.no === request.beatNo);
    if (!beat) {
      throw failure(
        'production_storybook',
        'invalid_input',
        `beat ${request.beatNo} does not exist`,
      );
    }
    return beat;
  }

  private get(): Storybook {
    return clone(this.book);
  }

  private remove(): null {
    this.book = { chapters: [], entries: this.book.entries };
    return null;
  }

  private save(args: Args): StorybookChapter {
    const request = args?.['request'] as { beats: StorybookBeatDraft[] };
    const chapter = this.chapterIn(args);
    const drafts = request.beats;
    chapter.beats = drafts.map((draft, index) => this.beatOf(chapter, drafts, index));
    return clone(chapter);
  }

  private beatOf(
    chapter: StorybookChapter,
    drafts: StorybookBeatDraft[],
    index: number,
  ): StorybookBeat {
    const draft = drafts[index];
    const next = drafts[index + 1];
    const kept = chapter.beats.find((beat) => beat.from === draft.from && beat.to === draft.to);
    return {
      no: index + 1,
      sceneId: `scene-${index + 1}`,
      from: draft.from,
      to: draft.to,
      startMs: index === 0 ? 0 : startOf(chapter, draft.from),
      endMs: next ? startOf(chapter, next.from) : chapter.totalMs,
      shot: draft.shot,
      characters: draft.characters,
      location: draft.location,
      variants: draft.variants,
      prompt: draft.prompt,
      image: kept?.image ?? null,
      cast: draft.characters,
      place: draft.location,
    };
  }

  private render(args: Args): StorybookChapter {
    return this.paint(args, 'rendered');
  }

  private import(args: Args): StorybookChapter {
    return this.paint(args, 'imported');
  }

  private paint(args: Args, label: string): StorybookChapter {
    const chapter = this.chapterIn(args);
    const beat = this.beatIn(chapter, args);
    this.stamp += 1;
    beat.image = `${SERVER_IMAGE_PREFIX}/${beat.sceneId}/${label}-${this.stamp}.png`;
    return clone(chapter);
  }

  private clear(args: Args): StorybookChapter {
    const chapter = this.chapterIn(args);
    this.beatIn(chapter, args).image = null;
    return clone(chapter);
  }

  private register(): void {
    this.ipc
      .reply('production_storybook_pick', null)
      .on('production_storybook_get', this.get.bind(this))
      .on('production_storybook_delete', this.remove.bind(this))
      .on('production_storybook_save', this.save.bind(this))
      .on('production_storybook_render', this.render.bind(this))
      .on('production_storybook_import', this.import.bind(this))
      .on('production_storybook_clear', this.clear.bind(this));
  }
}

export function storybookBlock(
  id: string,
  startMs: number,
  endMs: number,
  text: string,
): StorybookBlock {
  return { id, startMs, endMs, text };
}

export function storybookBeat(
  no: number,
  from: string,
  to: string,
  startMs: number,
  endMs: number,
  partial: Partial<StorybookBeat> = {},
): StorybookBeat {
  return {
    no,
    sceneId: `scene-${no}`,
    from,
    to,
    startMs,
    endMs,
    shot: '',
    characters: [],
    location: null,
    variants: {},
    prompt: '',
    image: null,
    cast: [],
    place: null,
    ...partial,
  };
}

export function storybookChapter(
  seq: number,
  blocks: StorybookBlock[],
  beats: StorybookBeat[],
  partial: Partial<StorybookChapter> = {},
): StorybookChapter {
  return {
    id: chapterIdOf(seq),
    no: seq,
    title: `Chapter ${seq}`,
    beatSeconds: 8,
    totalMs: blocks.at(-1)?.endMs ?? 0,
    beats,
    blocks,
    ...partial,
  };
}

export function storybookVariant(id: string, name: string, base = false): StorybookVariant {
  return { id, name, base };
}

export function storybookEntry(
  id: string,
  kind: StorybookEntryKind,
  name: string,
  variants: StorybookVariant[],
): StorybookEntry {
  return { id, kind, name, image: null, variants };
}

export function defaultEntries(): StorybookEntry[] {
  return [
    storybookEntry(LIN_ID, 'character', 'Lin', [
      storybookVariant('lin-base', 'Base', true),
      storybookVariant('lin-coat', 'Winter coat'),
    ]),
    storybookEntry(WEI_ID, 'character', 'Wei', [storybookVariant('wei-base', 'Base', true)]),
    storybookEntry(HARBOR_ID, 'location', 'Harbor', [
      storybookVariant('harbor-base', 'Base', true),
      storybookVariant('harbor-night', 'At night'),
    ]),
  ];
}

export function chapterBlocks(seq: number, count = 4): StorybookBlock[] {
  return Array.from({ length: count }, (_, index) =>
    storybookBlock(
      `c${seq}b${index + 1}`,
      index * 2000,
      (index + 1) * 2000,
      `Chapter ${seq} line ${index + 1}.`,
    ),
  );
}

export function drawnChapter(seq: number): StorybookChapter {
  const blocks = chapterBlocks(seq);
  return storybookChapter(seq, blocks, [
    storybookBeat(1, `c${seq}b1`, `c${seq}b2`, 0, 4000, {
      shot: 'wide shot',
      image: FIRST_IMAGE,
      cast: [LIN_ID],
      characters: [LIN_ID],
      place: HARBOR_ID,
      location: HARBOR_ID,
      variants: { [LIN_ID]: 'lin-base', [HARBOR_ID]: 'harbor-night' },
      prompt: 'Lin waits on the pier.',
    }),
    storybookBeat(2, `c${seq}b3`, `c${seq}b4`, 4000, 8000),
  ]);
}

export function bareChapter(seq: number, blockCount = 4): StorybookChapter {
  return storybookChapter(seq, chapterBlocks(seq, blockCount), []);
}

export function silentChapter(seq: number): StorybookChapter {
  return storybookChapter(seq, [], [], { totalMs: 0 });
}

export function defaultBook(): Storybook {
  return {
    chapters: [drawnChapter(1), bareChapter(2), silentChapter(3)],
    entries: defaultEntries(),
  };
}

export function emptyBook(): Storybook {
  return { chapters: [], entries: [] };
}

export function planSubtask(id: string, status: TaskStatus, error = ''): PipelineSubtask {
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

export function storyTask(
  seq: number,
  status: TaskStatus,
  subtasks: PipelineSubtask[] = [],
): PipelineTask {
  return { ...pipelineTask(status, 0, chapterIdOf(seq)), id: seq, subtasks };
}

export function storySnapshot(
  kind: 'storybookBeats' | 'storybookImages',
  status: PipelineStatus,
  tasks: PipelineTask[],
  partial: Partial<PipelineSnapshot> = {},
): PipelineSnapshot {
  const id = kind === 'storybookBeats' ? BEATS_PIPELINE_ID : IMAGES_PIPELINE_ID;
  return scriptSnapshot(AUDIOBOOK_PROJECT_ID, status, tasks, { id, kind, ...partial });
}

export function startedStory(kind: 'storybookBeats' | 'storybookImages') {
  return (args: Args): PipelineSnapshot => {
    const tasks = (args?.['tasks'] as TaskRequest[]).map((task, index) => ({
      ...pipelineTask('running', 0, task.chapterId),
      id: index + 1,
      subtasks: (task.subtasks ?? []).map((subtask) => planSubtask(subtask.id, 'queued')),
    }));
    return storySnapshot(kind, 'running', tasks);
  };
}

export function createStorybookWorld(options: StorybookWorldOptions = {}): StorybookWorld {
  const world = createScriptingWorld();
  const storybook = new FakeStorybook(world.ipc, options.book ?? defaultBook());
  const media = new FakeNarration(world.ipc);
  supportScrolling();
  return { ...world, media, storybook };
}

function supportScrolling(): void {
  if (typeof Element.prototype.scrollIntoView !== 'function') {
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      value: () => undefined,
    });
  }
}

export function activeScope(
  fixture: ComponentFixture<unknown>,
  scopeTestId: string,
): string | undefined {
  return all(fixture, scopeTestId).find((item) => item.classList.contains('is-on'))?.dataset[
    'mode'
  ];
}

export async function chooseScope(
  fixture: ComponentFixture<unknown>,
  scopeTestId: string,
  mode: string,
): Promise<void> {
  const option = all(fixture, scopeTestId).find((item) => item.dataset['mode'] === mode);
  option?.querySelector<HTMLInputElement>('input')?.click();
  await flush(fixture);
}

export async function setChapterRange(
  fixture: ComponentFixture<unknown>,
  prefix: string,
  from: string,
  to: string,
): Promise<void> {
  await type(fixture, `${prefix}-from`, from);
  await commit(fixture, `${prefix}-from`);
  await type(fixture, `${prefix}-to`, to);
  await commit(fixture, `${prefix}-to`);
}
