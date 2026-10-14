import { LibraryImage } from '@services/models/library.models';
import { LookbookBook, LookbookEntry, LookbookGroup } from '@services/models/lookbook.models';
import { LookbookImage, LookbookImportRequest } from '@services/models/lookbook.models';
import { LookbookKind, LookbookVariant, LookbookVersion } from '@services/models/lookbook.models';
import { WireKnowledge } from '@services/models/novel.models';
import { PromptDefault } from '@services/models/prompt.models';

import { FakeIpc } from './fake-ipc';
import { libraryImage } from './library-fixtures';
import { createProjectWorld, ProjectWorld } from './project-fixtures';
import { FILM_NOVEL_PROJECT_ID, scriptChapters, scriptingProjects } from './scripting-fixtures';
import { knowledgeBook } from './scripting-fixtures';

type Args = Record<string, unknown> | undefined;

export const LOOKBOOK_PROJECT_ID = FILM_NOVEL_PROJECT_ID;

export const RANDOM_DESCRIPTION = 'A weathered ranger in a green cloak.';

export const LIN_LOOKS = ['Lin wore a green cloak.', "A silver mask hid Lin's face."];

export const PICKED_FILE = 'C:/images/concept.png';

export const LIBRARY_IMAGE_ID = 11;

const IMAGE_AT = '2026-12-03T10:00:00Z';

const LOOKBOOK_PROMPTS: PromptDefault[] = [
  { kind: 'lookbook.character.base', body: 'Base of {{entry.name}}: {{entry.description}}' },
  {
    kind: 'lookbook.character.outfit',
    body: 'Outfit {{variant.name}} of {{entry.name}}: {{variant.description}}',
  },
  { kind: 'lookbook.location.base', body: 'Place {{entry.name}}: {{entry.description}}' },
  {
    kind: 'lookbook.location.variant',
    body: 'Place {{entry.name}} as {{variant.name}}: {{variant.description}}',
  },
  { kind: 'lookbook.artifact', body: 'Artifact {{entry.name}}: {{entry.description}}' },
];

export interface LookbookWorld extends ProjectWorld {
  lookbook: FakeLookbook;
}

export interface LookbookWorldOptions {
  book?: LookbookBook | null;
  chapters?: number;
  libraryImages?: LibraryImage[];
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function evidence(quote: string) {
  return [{ chapter: 1, p: 1, q: quote, verified: true }];
}

function entityItem(id: string, type: string, name: string): WireKnowledge['items'][number] {
  return { kind: 'entity', id, type, name, titles: [], aliases: [], ev: evidence(name), stale: [] };
}

function factItem(
  id: string,
  pred: string,
  subject: string,
  object: string | null,
  quote: string,
): WireKnowledge['items'][number] {
  return { kind: 'fact', id, pred, subject, object, ev: evidence(quote), stale: [] };
}

export function lookbookKnowledge(): WireKnowledge {
  const base = knowledgeBook([1, 2], []);
  return {
    ...base,
    items: [
      entityItem('kb-lin', 'character', 'Lin'),
      entityItem('kb-wei', 'character', 'Wei'),
      entityItem('kb-city', 'location', 'Old City'),
      entityItem('kb-sword', 'artifact', 'Jade Sword'),
      entityItem('kb-clan', 'organization', 'Iron Clan'),
      factItem('f-1', 'appearance', 'kb-lin', null, LIN_LOOKS[0]),
      factItem('f-2', 'persona_of', 'kb-mask', 'kb-lin', 'The mask was Lin.'),
      factItem('f-3', 'appearance', 'kb-mask', null, LIN_LOOKS[1]),
      factItem('f-4', 'appearance', 'kb-lin', null, LIN_LOOKS[0]),
    ],
  };
}

export function lookbookVersion(no: number, path = `assets/v${no}.png`): LookbookVersion {
  return { no, path, at: IMAGE_AT, source: 'generated' };
}

export function lookbookVariant(
  id: string,
  name: string,
  partial: Partial<LookbookVariant> = {},
): LookbookVariant {
  const versions = partial.versions ?? [];
  return {
    id,
    name,
    base: false,
    description: '',
    prompt: '',
    active: versions.at(-1)?.no ?? null,
    versions,
    ...partial,
  };
}

export function baseVariant(id: string, partial: Partial<LookbookVariant> = {}): LookbookVariant {
  return lookbookVariant(id, 'Base look', { base: true, ...partial });
}

export function lookbookEntry(
  id: string,
  kind: LookbookKind,
  name: string,
  partial: Partial<LookbookEntry> = {},
): LookbookEntry {
  return {
    id,
    kind,
    kbId: null,
    name,
    groupId: null,
    description: '',
    chapters: [],
    variants: [baseVariant(`${id}-base`)],
    ...partial,
  };
}

export function lookbookGroup(id: string, kind: LookbookKind, name: string): LookbookGroup {
  return { id, kind, name };
}

export function lookbookBook(
  entries: LookbookEntry[] = [],
  partial: Partial<LookbookBook> = {},
): LookbookBook {
  return { engine: 'codex', groups: [], entries, seq: 10, ...partial };
}

export class FakeLookbook {
  book: LookbookBook | null;
  description = RANDOM_DESCRIPTION;
  picked: string | null = PICKED_FILE;
  private shots = 0;

  constructor(
    readonly ipc: FakeIpc,
    seed: LookbookBook | null,
  ) {
    this.book = seed ? clone(seed) : null;
    this.register();
  }

  entry(id: string): LookbookEntry | undefined {
    return this.book?.entries.find((entry) => entry.id === id);
  }

  variant(entryId: string, variantId: string): LookbookVariant | undefined {
    return this.entry(entryId)?.variants.find((variant) => variant.id === variantId);
  }

  private get(): LookbookBook | null {
    return this.book ? clone(this.book) : null;
  }

  private save(args: Args): null {
    this.book = clone(args?.['book'] as LookbookBook);
    return null;
  }

  private generate(): LookbookImage {
    this.shots += 1;
    return { path: `assets/gen-${this.shots}.png`, at: IMAGE_AT, source: 'generated' };
  }

  private random(): string {
    return this.description;
  }

  private pick(): string | null {
    return this.picked;
  }

  private import(args: Args): LookbookImage {
    const request = args?.['request'] as LookbookImportRequest;
    this.shots += 1;
    const uploaded = request.source.kind === 'file';
    return {
      path: `assets/${uploaded ? 'up' : 'lib'}-${this.shots}.png`,
      at: IMAGE_AT,
      source: uploaded ? 'uploaded' : 'library',
    };
  }

  private register(): void {
    this.ipc
      .on('lookbook_get', this.get.bind(this))
      .on('lookbook_save', this.save.bind(this))
      .on('lookbook_generate', this.generate.bind(this))
      .on('lookbook_random', this.random.bind(this))
      .on('lookbook_pick', this.pick.bind(this))
      .on('lookbook_import', this.import.bind(this));
  }
}

export function createLookbookWorld(options: LookbookWorldOptions = {}): LookbookWorld {
  const world = createProjectWorld({
    chapters: scriptChapters(options.chapters),
    projects: scriptingProjects(),
  });
  world.ipc
    .reply('novel_knowledge_get', lookbookKnowledge())
    .reply('prompt_defaults_get', LOOKBOOK_PROMPTS)
    .reply('library_image_list', options.libraryImages ?? [])
    .reply('library_image_thumb', 'assets/thumb.png');
  return { ...world, lookbook: new FakeLookbook(world.ipc, options.book ?? null) };
}

export function libraryPhoto(id = LIBRARY_IMAGE_ID, name = 'forest.png'): LibraryImage {
  return libraryImage({ id, name });
}
