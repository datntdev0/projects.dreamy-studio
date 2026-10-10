import {
  LookbookBook,
  LookbookImage,
  LookbookImportRequest,
} from '@features/preproduction/lookbook/lookbook.models';
import { WireKnowledge } from '@services/models/novel.models';

import { DEMO_IMAGE_PATHS, demoBook, LookbookDemoSubject } from './lookbook.demo';
import { LOOKBOOK_KB_ITEMS, LOOKBOOK_NOVEL_ID } from './lookbook.fixtures';
import { delay } from './novel-screen.helpers';
import { IpcHandlers } from './screen.mocks';

const GENERATE_MS = 1500;
const RANDOM_DESCRIPTION =
  'Thiếu niên mười bảy tuổi, dáng cao gầy, da ngăm nắng, gương mặt góc cạnh, mắt nâu sẫm, tóc đen dài buộc đuôi ngựa cao, vết sẹo mảnh trên chân mày trái.';

interface LookbookMockState {
  books: Record<number, LookbookBook>;
  seq: number;
}

function withLookbookItems(wire: WireKnowledge): WireKnowledge {
  return { ...wire, items: [...wire.items, ...structuredClone(LOOKBOOK_KB_ITEMS)] };
}

function subjectsOf(wire: WireKnowledge): LookbookDemoSubject[] {
  return withLookbookItems(wire).items.flatMap((item) =>
    item.kind === 'entity' ? [{ kbId: item.id, kind: item.type, name: item.name }] : [],
  );
}

function nextImage(state: LookbookMockState, source: LookbookImage['source']): LookbookImage {
  const path = DEMO_IMAGE_PATHS[state.seq % DEMO_IMAGE_PATHS.length];
  state.seq += 1;
  return { path, at: new Date().toISOString(), source };
}

async function generate(state: LookbookMockState): Promise<LookbookImage> {
  await delay(GENERATE_MS);
  return nextImage(state, 'generated');
}

async function randomDescription(): Promise<string> {
  await delay(GENERATE_MS);
  return RANDOM_DESCRIPTION;
}

function importImage(state: LookbookMockState, request: LookbookImportRequest): LookbookImage {
  return nextImage(state, request.source.kind === 'file' ? 'uploaded' : 'library');
}

function getBook(
  state: LookbookMockState,
  source: IpcHandlers,
  args: Record<string, unknown>,
): LookbookBook | null {
  const projectId = Number(args['projectId']);
  const stored = state.books[projectId];
  if (stored) {
    return structuredClone(stored);
  }
  const wire = source['novel_knowledge_get']({ novelId: LOOKBOOK_NOVEL_ID }) as WireKnowledge;
  return demoBook(subjectsOf(wire));
}

function saveBook(state: LookbookMockState, args: Record<string, unknown>): null {
  state.books[Number(args['projectId'])] = structuredClone(args['book'] as LookbookBook);
  return null;
}

export function lookbookHandlers(source: IpcHandlers): IpcHandlers {
  const get = source['novel_knowledge_get'];
  const state: LookbookMockState = { books: {}, seq: 0 };
  return {
    novel_knowledge_get: (args) => {
      const wire = get(args) as WireKnowledge;
      return args['novelId'] === LOOKBOOK_NOVEL_ID ? withLookbookItems(wire) : wire;
    },
    lookbook_get: (args) => getBook(state, source, args),
    lookbook_save: (args) => saveBook(state, args),
    lookbook_pick: () => DEMO_IMAGE_PATHS[0],
    lookbook_generate: () => generate(state),
    lookbook_random: () => randomDescription(),
    lookbook_import: (args) => importImage(state, args['request'] as LookbookImportRequest),
  };
}
