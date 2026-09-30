import { snapValue } from './canvas.edit';
import { CanvasClipboard, CanvasGraph, CanvasNode } from './canvas.models';
import { nextId } from './canvas.rules';

interface PasteOptions {
  origin: { x: number; y: number };
  snap: boolean;
}

export interface PasteResult {
  graph: CanvasGraph;
  ids: string[];
}

function detached(node: CanvasNode): CanvasNode {
  return {
    ...node,
    values: { ...node.values },
    status: 'idle',
    progress: 0,
    dirty: true,
    error: null,
    result: null,
  };
}

export function clipboardOf(graph: CanvasGraph, ids: string[]): CanvasClipboard | null {
  const nodes = graph.nodes.filter((node) => ids.includes(node.id)).map(detached);
  if (nodes.length === 0) {
    return null;
  }
  const links = graph.links.filter(
    (link) => ids.includes(link.from.node) && ids.includes(link.to.node),
  );
  return { nodes, links: links.map((link) => ({ ...link })) };
}

export function boundsOrigin(nodes: CanvasNode[]): { x: number; y: number } {
  return {
    x: Math.min(...nodes.map((node) => node.x)),
    y: Math.min(...nodes.map((node) => node.y)),
  };
}

function freshIds(prefix: string, sources: string[], existing: string[]): Map<string, string> {
  const taken = [...existing];
  const mapping = new Map<string, string>();
  for (const source of sources) {
    const id = nextId(prefix, taken);
    taken.push(id);
    mapping.set(source, id);
  }
  return mapping;
}

export function pasteClipboard(
  graph: CanvasGraph,
  clip: CanvasClipboard,
  options: PasteOptions,
): PasteResult {
  const corner = boundsOrigin(clip.nodes);
  const nodeIds = freshIds(
    'n',
    clip.nodes.map((node) => node.id),
    graph.nodes.map((node) => node.id),
  );
  const linkIds = freshIds(
    'l',
    clip.links.map((link) => link.id),
    graph.links.map((link) => link.id),
  );
  const nodes = clip.nodes.map((node) => ({
    ...detached(node),
    id: nodeIds.get(node.id) ?? node.id,
    x: snapValue(options.snap, options.origin.x + node.x - corner.x),
    y: snapValue(options.snap, options.origin.y + node.y - corner.y),
  }));
  const links = clip.links.map((link) => ({
    id: linkIds.get(link.id) ?? link.id,
    from: { node: nodeIds.get(link.from.node) ?? link.from.node, slot: link.from.slot },
    to: { node: nodeIds.get(link.to.node) ?? link.to.node, slot: link.to.slot },
  }));
  return {
    graph: { ...graph, nodes: [...graph.nodes, ...nodes], links: [...graph.links, ...links] },
    ids: nodes.map((node) => node.id),
  };
}
