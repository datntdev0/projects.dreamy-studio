import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LibraryContextService } from '@services/library-context.service';
import { KindCounts, LibraryCollection, LibraryImage } from '@services/models/library.models';
import { LibraryKind, LibraryPrompt, LibrarySound } from '@services/models/library.models';
import { LibrarySummary, LibraryTag, LibraryVoice } from '@services/models/library.models';
import { DesktopIpcError } from '@shared/desktop/desktop-ipc-error';
import { expect } from 'vitest';

import { eventually, find, flush } from './dom';
import { FakeIpc } from './fake-ipc';
import { enterWorkspace, WORKSPACE } from './novel-fixtures';
import { createTestWorld, TestWorld } from './world';

type Args = Record<string, unknown> | undefined;

export const KINDS: LibraryKind[] = ['image', 'sound', 'video', 'prompt', 'voice'];

export const CREATED_AT = '2026-12-01T10:00:00Z';

export const HERO_COLLECTION_ID = 1;

export const VILLAIN_COLLECTION_ID = 2;

const NO_COUNTS: KindCounts = { image: 0, sound: 0, video: 0, prompt: 0, voice: 0 };

const EMPTY_LISTS = [
  'library_image_list',
  'library_sound_list',
  'library_video_list',
  'library_prompt_list',
  'library_voice_list',
  'library_pronunciation_list',
];

export interface LibraryWorld extends TestWorld {
  library: FakeLibrary;
}

export interface LibrarySeed {
  collections: LibraryCollection[];
  tags: LibraryTag[];
  unfiled: KindCounts;
}

function addCounts(first: KindCounts, second: KindCounts): KindCounts {
  const total = { ...NO_COUNTS };
  for (const kind of KINDS) {
    total[kind] = first[kind] + second[kind];
  }
  return total;
}

function total(counts: KindCounts): number {
  return KINDS.reduce(sumKind.bind(null, counts), 0);
}

function sumKind(counts: KindCounts, sum: number, kind: LibraryKind): number {
  return sum + counts[kind];
}

function hasName(name: string, collection: LibraryCollection): boolean {
  return collection.name.toLowerCase() === name.toLowerCase();
}

function hasTag(tag: string, row: LibraryTag): boolean {
  return row.tag === tag;
}

function hasId(id: number, collection: LibraryCollection): boolean {
  return collection.id === id;
}

function hasLabel(label: string, button: HTMLButtonElement): boolean {
  return button.textContent?.trim() === label;
}

function segmentButton(
  fixture: ComponentFixture<unknown>,
  segmentsTestId: string,
  label: string,
): HTMLButtonElement | undefined {
  const buttons = Array.from(find(fixture, segmentsTestId)?.querySelectorAll('button') ?? []);
  return buttons.find(hasLabel.bind(null, label));
}

function failure(command: string, code: string): DesktopIpcError {
  return new DesktopIpcError(command, { code, detail: code });
}

export class FakeLibrary {
  readonly collections: LibraryCollection[];
  readonly tags: LibraryTag[];
  unfiled: KindCounts;
  private nextId = 100;

  constructor(
    readonly ipc: FakeIpc,
    seed: LibrarySeed,
  ) {
    this.collections = [...seed.collections];
    this.tags = [...seed.tags];
    this.unfiled = seed.unfiled;
    this.register();
  }

  summary(): LibrarySummary {
    const filed = this.collections.reduce(this.addCollection, { ...NO_COUNTS });
    return { assets: addCounts(filed, this.unfiled), unfiled: this.unfiled };
  }

  private addCollection(sum: KindCounts, collection: LibraryCollection): KindCounts {
    return addCounts(sum, collection.counts);
  }

  private createCollection(args: Args): LibraryCollection {
    const input = args?.['input'] as { name: string; description?: string };
    if (this.collections.some(hasName.bind(null, input.name))) {
      throw failure('library_collection_create', 'collection_exists');
    }
    const created = {
      id: this.nextId++,
      name: input.name,
      description: input.description ?? '',
      createdAt: CREATED_AT,
      updatedAt: CREATED_AT,
      counts: { ...NO_COUNTS },
    };
    this.collections.push(created);
    return created;
  }

  private updateCollection(args: Args): LibraryCollection {
    const current = this.collections.find(hasId.bind(null, Number(args?.['id'])));
    if (!current) {
      throw failure('library_collection_update', 'collection_not_found');
    }
    Object.assign(current, args?.['patch']);
    return { ...current };
  }

  private deleteCollection(args: Args): number {
    const id = Number(args?.['id']);
    const current = this.collections.find(hasId.bind(null, id));
    if (!current) {
      throw failure('library_collection_delete', 'collection_not_found');
    }
    this.unfiled = addCounts(this.unfiled, current.counts);
    this.collections.splice(this.collections.indexOf(current), 1);
    return total(current.counts);
  }

  private renameTag(args: Args): LibraryTag {
    const from = this.tagRow('library_tag_rename', String(args?.['from']));
    const to = String(args?.['to']);
    if (this.tags.some(hasTag.bind(null, to))) {
      throw failure('library_tag_rename', 'tag_exists');
    }
    from.tag = to;
    return { ...from };
  }

  private mergeTag(args: Args): LibraryTag {
    const from = this.tagRow('library_tag_merge', String(args?.['from']));
    const into = this.tagRow('library_tag_merge', String(args?.['into']));
    into.counts = addCounts(into.counts, from.counts);
    this.tags.splice(this.tags.indexOf(from), 1);
    return { ...into };
  }

  private deleteTag(args: Args): number {
    const row = this.tagRow('library_tag_delete', String(args?.['tag']));
    this.tags.splice(this.tags.indexOf(row), 1);
    return total(row.counts);
  }

  private tagRow(command: string, tag: string): LibraryTag {
    const row = this.tags.find(hasTag.bind(null, tag));
    if (!row) {
      throw failure(command, 'tag_not_found');
    }
    return row;
  }

  private register(): void {
    for (const command of EMPTY_LISTS) {
      this.ipc.reply(command, []);
    }
    this.ipc
      .reply('workspace_current', WORKSPACE)
      .on('library_collection_list', this.listCollections.bind(this))
      .on('library_tag_list', this.listTags.bind(this))
      .on('library_summary', this.summary.bind(this))
      .on('library_collection_create', this.createCollection.bind(this))
      .on('library_collection_update', this.updateCollection.bind(this))
      .on('library_collection_delete', this.deleteCollection.bind(this))
      .on('library_tag_rename', this.renameTag.bind(this))
      .on('library_tag_merge', this.mergeTag.bind(this))
      .on('library_tag_delete', this.deleteTag.bind(this));
  }

  private listCollections(): LibraryCollection[] {
    return this.collections.map(copyCollection);
  }

  private listTags(): LibraryTag[] {
    return this.tags.map(copyTag);
  }
}

function copyCollection(collection: LibraryCollection): LibraryCollection {
  return { ...collection, counts: { ...collection.counts } };
}

function copyTag(row: LibraryTag): LibraryTag {
  return { ...row, counts: { ...row.counts } };
}

export function counts(partial: Partial<KindCounts> = {}): KindCounts {
  return { ...NO_COUNTS, ...partial };
}

export function collectionRow(
  id: number,
  name: string,
  partial: Partial<KindCounts> = {},
): LibraryCollection {
  return {
    id,
    name,
    description: `${name} description`,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    counts: counts(partial),
  };
}

export function tagRow(tag: string, partial: Partial<KindCounts> = {}): LibraryTag {
  return { tag, counts: counts(partial) };
}

export function defaultSeed(): LibrarySeed {
  return {
    collections: [
      collectionRow(HERO_COLLECTION_ID, 'Hero Art', { image: 3, prompt: 1 }),
      collectionRow(VILLAIN_COLLECTION_ID, 'Villains', { image: 1 }),
    ],
    tags: [
      tagRow('forest', { image: 3, prompt: 1 }),
      tagRow('night', { image: 1, sound: 1 }),
      tagRow('hero', { image: 1 }),
    ],
    unfiled: counts({ image: 2, sound: 1 }),
  };
}

export function createLibraryWorld(seed: LibrarySeed = defaultSeed()): LibraryWorld {
  const ipc = new FakeIpc();
  const library = new FakeLibrary(ipc, seed);
  return { ...createTestWorld(ipc), library };
}

export function libraryImage(partial: Partial<LibraryImage> = {}): LibraryImage {
  return {
    id: 1,
    name: 'sunrise.png',
    ext: 'png',
    size: 2048,
    width: 640,
    height: 480,
    rights: 'own',
    origin: 'upload',
    collectionId: null,
    tags: [],
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...partial,
  };
}

export function librarySound(partial: Partial<LibrarySound> = {}): LibrarySound {
  return {
    id: 1,
    name: 'rain.mp3',
    ext: 'mp3',
    size: 4096,
    durationMs: 12_000,
    sampleRate: 44_100,
    channels: 2,
    overview: [],
    rights: 'own',
    origin: 'upload',
    collectionId: null,
    tags: [],
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...partial,
  };
}

export function libraryPrompt(partial: Partial<LibraryPrompt> = {}): LibraryPrompt {
  const text = partial.text ?? 'Paint {{subject}}';
  return {
    id: 1,
    name: 'Portrait',
    kind: 'general',
    text,
    size: new TextEncoder().encode(text).length,
    rights: 'own',
    origin: 'written',
    collectionId: null,
    tags: [],
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...partial,
  };
}

export function libraryVoice(partial: Partial<LibraryVoice> = {}): LibraryVoice {
  return {
    id: 1,
    name: 'Narrator',
    engine: 'vieneu-turbo',
    engineKind: 'local',
    source: 'preset',
    language: 'vi',
    gender: 'female',
    preset: 'hoai-my',
    referenceKind: null,
    referenceSoundId: null,
    referenceName: '',
    referenceText: '',
    sampleText: '',
    rights: 'own',
    collectionId: null,
    tags: [],
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...partial,
  };
}

export async function choose(
  fixture: ComponentFixture<unknown>,
  segmentsTestId: string,
  label: string,
): Promise<void> {
  const button = segmentButton(fixture, segmentsTestId, label);
  if (!button) {
    throw new Error(`no option ${label} in ${segmentsTestId}`);
  }
  button.click();
  await flush(fixture);
}

export async function enterLibrary(fixtures: ComponentFixture<unknown>[]): Promise<void> {
  for (const fixture of fixtures) {
    await flush(fixture);
  }
  await enterWorkspace();
  for (const fixture of fixtures) {
    await flush(fixture);
  }
  await eventually(fixtures[0], expectTaxonomyLoaded);
  for (const fixture of fixtures) {
    await flush(fixture);
  }
}

export function optionLabel(
  fixture: ComponentFixture<unknown>,
  pickerTestId: string,
  value: string,
): string {
  const option = find(fixture, pickerTestId)?.querySelector(`[data-value="${value}"]`);
  return (option?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

export function optionDisabled(
  fixture: ComponentFixture<unknown>,
  pickerTestId: string,
  value: string,
): boolean | undefined {
  const option = find(fixture, pickerTestId)?.querySelector(`[data-value="${value}"]`);
  return (option as HTMLButtonElement | null | undefined)?.disabled;
}

export function segmentDisabled(
  fixture: ComponentFixture<unknown>,
  segmentsTestId: string,
  label: string,
): boolean | undefined {
  return segmentButton(fixture, segmentsTestId, label)?.disabled;
}

function expectTaxonomyLoaded(): void {
  expect(TestBed.inject(LibraryContextService).taxonomyLoaded()).toBe(true);
}
