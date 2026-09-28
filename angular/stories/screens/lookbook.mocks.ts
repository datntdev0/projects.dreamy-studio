import { WireKnowledge } from '@services/models/novel.models';

import { LOOKBOOK_KB_ITEMS, LOOKBOOK_NOVEL_ID } from './lookbook.fixtures';
import { IpcHandlers } from './screen.mocks';

function withLookbookItems(wire: WireKnowledge): WireKnowledge {
  return { ...wire, items: [...wire.items, ...structuredClone(LOOKBOOK_KB_ITEMS)] };
}

export function lookbookHandlers(source: IpcHandlers): IpcHandlers {
  const get = source['novel_knowledge_get'];
  return {
    novel_knowledge_get: (args) => {
      const wire = get(args) as WireKnowledge;
      return args['novelId'] === LOOKBOOK_NOVEL_ID ? withLookbookItems(wire) : wire;
    },
  };
}
