// prettier-ignore
import { CharacterBook, GenerateSheetRequest, ImportSheetRequest, SheetFile } from '@features/character/character.models';
import { progressOf } from '@features/character/character.rules';
import { KnowledgeFact, WireKnowledge } from '@features/novel/novel.knowledge.models';
import { ProjectModuleState } from '@features/project/project.models';

import { sheetArt } from './character.art';
import { seedCharacterBooks } from './character.fixtures';
import { libraryAssetHandlers } from './library-management.mocks';
import { evidence } from './novel-knowledge.fixtures';
import { projectModuleStatesFor } from './project-management.fixtures';
import { IpcHandlers } from './screen.mocks';

const GENERATE_MS = 1600;
const IMPORT_MS = 400;
const PICKED_FILE = 'D:/Art/harbor-master-sheet.png';

const LOOK_FACTS: KnowledgeFact[] = [
  {
    id: 'F90',
    kind: 'fact',
    pred: 'appearance',
    subject: 'E6',
    object: null,
    stale: [],
    ev: [evidence(2, 2, 'đôi găng tay đen và chiếc trâm hình mặt trời trên cổ áo nhung')],
  },
  {
    id: 'F91',
    kind: 'fact',
    pred: 'appearance',
    subject: 'E16',
    object: null,
    stale: [],
    ev: [evidence(2, 4, 'lưng còng, quấn chiếc khăn len xám đã sờn')],
  },
  {
    id: 'F92',
    kind: 'fact',
    pred: 'age',
    subject: 'E16',
    object: null,
    stale: [],
    ev: [evidence(2, 4, 'một bà lão đã ngoài bảy mươi')],
  },
];

export interface CharacterMockState {
  books: Record<number, CharacterBook>;
  seq: number;
}

interface SheetOwner {
  projectId: number;
  characterId: string;
  outfitId: string;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function projectIdOf(args: Record<string, unknown>): number {
  return Number(args['projectId']);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function artFor(state: CharacterMockState, owner: SheetOwner): string {
  const character = state.books[owner.projectId]?.characters.find(
    (item) => item.id === owner.characterId,
  );
  const outfit = character?.outfits.find((item) => item.id === owner.outfitId);
  state.seq += 1;
  return sheetArt({
    look: character?.look ?? '',
    outfit: outfit?.desc ?? '',
    base: outfit?.base ?? false,
    seed: state.seq,
  });
}

async function generateSheet(
  state: CharacterMockState,
  args: Record<string, unknown>,
): Promise<SheetFile> {
  const request = args['request'] as GenerateSheetRequest;
  await delay(GENERATE_MS);
  return {
    path: artFor(state, request),
    source: 'generated',
    provider: request.provider,
    prompt: request.prompt,
    reference: request.referencePath !== null,
    at: new Date().toISOString(),
  };
}

async function importSheet(
  state: CharacterMockState,
  library: IpcHandlers,
  args: Record<string, unknown>,
): Promise<SheetFile> {
  const request = args['request'] as ImportSheetRequest;
  await delay(IMPORT_MS);
  const source = request.source;
  const path =
    source.kind === 'library'
      ? String(library['library_image_thumb']({ id: source.imageId }))
      : artFor(state, request);
  return {
    path,
    source: source.kind === 'library' ? 'library' : 'uploaded',
    provider: null,
    prompt: '',
    reference: false,
    at: new Date().toISOString(),
  };
}

function withLooks(wire: WireKnowledge): WireKnowledge {
  return wire.items.length > 0 ? { ...wire, items: [...wire.items, ...LOOK_FACTS] } : wire;
}

function progressRow(book: CharacterBook): ProjectModuleState {
  const { done, total } = progressOf(book);
  const state = total > 0 && done === total ? 'done' : done > 0 ? 'doing' : 'idle';
  return { id: 'character', state, done, total, note: `${done}/${total} characters` };
}

function modulesOf(
  state: CharacterMockState,
  fallback: IpcHandlers,
  args: Record<string, unknown>,
): ProjectModuleState[] {
  const projectId = projectIdOf(args);
  const source = fallback['project_modules'];
  const rows = (source ? source(args) : projectModuleStatesFor(projectId)) as ProjectModuleState[];
  const book = state.books[projectId];
  return book ? rows.map((row) => (row.id === 'character' ? progressRow(book) : row)) : rows;
}

export function createCharacterState(): CharacterMockState {
  return { books: seedCharacterBooks(), seq: 0 };
}

export function characterHandlers(
  fallback: IpcHandlers,
  state: CharacterMockState = createCharacterState(),
): IpcHandlers {
  const library = libraryAssetHandlers();
  return {
    character_get: (args) => {
      const book = state.books[projectIdOf(args)];
      return book ? clone(book) : null;
    },
    character_save: (args) => {
      state.books[projectIdOf(args)] = clone(args['book'] as CharacterBook);
    },
    character_sheet_generate: (args) => generateSheet(state, args),
    character_sheet_import: (args) => importSheet(state, library, args),
    character_sheet_pick: () => PICKED_FILE,
    library_image_list: library['library_image_list'],
    library_image_thumb: library['library_image_thumb'],
    project_modules: (args) => modulesOf(state, fallback, args),
    knowledge_get: (args) => withLooks(fallback['knowledge_get'](args) as WireKnowledge),
  };
}
