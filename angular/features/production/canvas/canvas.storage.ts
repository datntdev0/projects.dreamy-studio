import {
  CanvasDocument,
  CanvasGraph,
  CanvasNode,
  CanvasStoredNode,
  CanvasView,
} from './canvas.models';
import { versionOf } from './canvas.versions';

export interface CanvasRestored {
  graph: CanvasGraph;
  view: CanvasView | null;
}

function storedNode(node: CanvasNode): CanvasStoredNode {
  const { id, type, x, y, title, values, enabled, collapsed, dirty, versions, version } = node;
  return { id, type, x, y, title, values, enabled, collapsed, dirty, versions, version };
}

function restoredNode(stored: CanvasStoredNode): CanvasNode {
  const node: CanvasNode = {
    ...stored,
    values: stored.values ?? {},
    versions: stored.versions ?? [],
    version: stored.version ?? null,
    status: 'idle',
    progress: 0,
    error: null,
    result: null,
  };
  const result = versionOf(node, node.version)?.result ?? null;
  return { ...node, result, dirty: node.dirty || result === null };
}

export function toDocument(graph: CanvasGraph, view: CanvasView | null): CanvasDocument {
  return { nodes: graph.nodes.map(storedNode), links: graph.links, groups: graph.groups, view };
}

export function fromDocument(document: CanvasDocument): CanvasRestored {
  return {
    graph: {
      nodes: (document.nodes ?? []).map(restoredNode),
      links: document.links ?? [],
      groups: document.groups ?? [],
    },
    view: document.view ?? null,
  };
}
