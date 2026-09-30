import { CanvasEndpoint, CanvasGraph, CanvasGroup, CanvasNode } from './canvas.models';
import { CanvasNodeDef, CanvasState, CanvasValue } from './canvas.models';
import { affected, defaultValues, inputLimit, inputLinks, nextId, nodeOf } from './canvas.rules';

export interface NodeMove {
  id: string;
  x: number;
  y: number;
}

export interface GroupRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const MIN_GROUP_WIDTH = 120;
const MIN_GROUP_HEIGHT = 80;
const SNAP_GRID = 10;

export function snapValue(enabled: boolean, value: number): number {
  return enabled ? Math.round(value / SNAP_GRID) * SNAP_GRID : value;
}

export function touched(state: CanvasState, graph: CanvasGraph): CanvasState {
  return graph === state.graph ? state : { ...state, graph, unsaved: true };
}

export function createNode(
  def: CanvasNodeDef,
  id: string,
  title: string,
  position: { x: number; y: number },
): CanvasNode {
  return {
    id,
    type: def.type,
    x: position.x,
    y: position.y,
    title,
    values: defaultValues(def),
    enabled: true,
    collapsed: false,
    status: 'idle',
    progress: 0,
    dirty: true,
    error: null,
    result: null,
    versions: [],
    version: null,
  };
}

export function patchNodes(
  graph: CanvasGraph,
  ids: string[],
  patch: (node: CanvasNode) => Partial<CanvasNode>,
): CanvasGraph {
  const nodes = graph.nodes.map((node) =>
    ids.includes(node.id) ? { ...node, ...patch(node) } : node,
  );
  return { ...graph, nodes };
}

export function markDirty(graph: CanvasGraph, ids: string[]): CanvasGraph {
  const hit = affected(graph, ids);
  const nodes = graph.nodes.map((node) => (hit.has(node.id) ? { ...node, dirty: true } : node));
  return { ...graph, nodes };
}

export function clearedError(node: CanvasNode): Partial<CanvasNode> {
  return node.status === 'error'
    ? { status: node.result ? 'done' : 'idle', error: null }
    : { error: node.error };
}

export function withValue(
  graph: CanvasGraph,
  id: string,
  key: string,
  value: CanvasValue,
): CanvasGraph {
  const patched = patchNodes(graph, [id], (node) => ({ values: { ...node.values, [key]: value } }));
  return markDirty(patched, [id]);
}

export function withEnabled(graph: CanvasGraph, ids: string[], enabled: boolean): CanvasGraph {
  return markDirty(
    patchNodes(graph, ids, () => ({ enabled })),
    ids,
  );
}

export function withCollapsed(graph: CanvasGraph, ids: string[], collapsed: boolean): CanvasGraph {
  return patchNodes(graph, ids, () => ({ collapsed }));
}

export function withLink(
  graph: CanvasGraph,
  from: CanvasEndpoint,
  to: CanvasEndpoint,
): CanvasGraph {
  const current = inputLinks(graph, to.node, to.slot);
  const overflow = new Set(
    current
      .slice(0, Math.max(0, current.length - inputLimit(graph, to) + 1))
      .map((link) => link.id),
  );
  const kept = graph.links.filter((link) => !overflow.has(link.id));
  const id = nextId(
    'l',
    graph.links.map((link) => link.id),
  );
  const linked = { ...graph, links: [...kept, { id, from, to }] };
  return markDirty(patchNodes(linked, [to.node], clearedError), [to.node]);
}

export function withoutLink(graph: CanvasGraph, linkId: string): CanvasGraph {
  const link = graph.links.find((item) => item.id === linkId);
  if (!link) {
    return graph;
  }
  return markDirty({ ...graph, links: graph.links.filter((item) => item !== link) }, [
    link.to.node,
  ]);
}

export function withoutNodes(graph: CanvasGraph, ids: string[]): CanvasGraph {
  const gone = new Set(ids);
  const orphaned = graph.links
    .filter((link) => gone.has(link.from.node) && !gone.has(link.to.node))
    .map((link) => link.to.node);
  const links = graph.links.filter((link) => !gone.has(link.from.node) && !gone.has(link.to.node));
  const nodes = graph.nodes.filter((node) => !gone.has(node.id));
  return markDirty({ ...graph, nodes, links }, orphaned);
}

export function moved(state: CanvasState, moves: NodeMove[], commit: boolean): CanvasState {
  const targets = new Map(moves.map((move) => [move.id, move]));
  const nodes = state.graph.nodes.map((node) => {
    const move = targets.get(node.id);
    if (!move) {
      return node;
    }
    return {
      ...node,
      x: snapValue(commit && state.snap, move.x),
      y: snapValue(commit && state.snap, move.y),
    };
  });
  const next = { ...state, graph: { ...state.graph, nodes } };
  return commit ? { ...next, unsaved: true } : next;
}

export function aligned(graph: CanvasGraph, ids: string[], axis: 'x' | 'y'): CanvasGraph {
  const nodes = ids.map((id) => nodeOf(graph, id)).filter((node) => node !== undefined);
  if (nodes.length < 2) {
    return graph;
  }
  const edge = Math.min(...nodes.map((node) => node[axis]));
  return patchNodes(graph, ids, () => ({ [axis]: edge }));
}

export function newGroup(
  graph: CanvasGraph,
  title: string,
  rect: GroupRect,
  snap: boolean,
): CanvasGroup {
  const id = nextId(
    'g',
    graph.groups.map((group) => group.id),
  );
  const x = snapValue(snap, rect.x);
  const y = snapValue(snap, rect.y);
  return { id, title, color: 'primary', x, y, w: rect.w, h: rect.h };
}

function snappedGroup(group: CanvasGroup, snap: boolean): CanvasGroup {
  return {
    ...group,
    x: snapValue(snap, group.x),
    y: snapValue(snap, group.y),
    w: Math.max(MIN_GROUP_WIDTH, snapValue(snap, group.w)),
    h: Math.max(MIN_GROUP_HEIGHT, snapValue(snap, group.h)),
  };
}

export function groupPatched(
  state: CanvasState,
  groupId: string,
  patch: Partial<Omit<CanvasGroup, 'id'>>,
  commit: boolean,
): CanvasState {
  const groups = state.graph.groups.map((group) => {
    if (group.id !== groupId) {
      return group;
    }
    const merged = { ...group, ...patch };
    return commit ? snappedGroup(merged, state.snap) : merged;
  });
  const next = { ...state, graph: { ...state.graph, groups } };
  return commit ? { ...next, unsaved: true } : next;
}
