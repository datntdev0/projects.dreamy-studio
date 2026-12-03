import { CANVAS_NODE_DEFS, ENGINE_KEY, FLOW_ENGINE } from './canvas.defs';
import { CanvasCondition, CanvasEndpoint, CanvasGraph, CanvasLink } from './canvas.models';
import { CanvasNode, CanvasNodeDef, CanvasPendingLink, CanvasSlotDef } from './canvas.models';
import { CanvasSocketType, CanvasValue, CanvasWidgetDef } from './canvas.models';
import { CanvasEngineLabels, remoteEngineLabels } from './canvas.output';

export interface CanvasMissingInput {
  node: string;
  slot: number;
}

const DEFS_BY_TYPE = new Map(CANVAS_NODE_DEFS.map((def) => [def.type, def]));

export function hasNodeDef(type: string): boolean {
  return DEFS_BY_TYPE.has(type);
}

export function nodeDef(type: string): CanvasNodeDef {
  const def = DEFS_BY_TYPE.get(type);
  if (!def) {
    throw new Error(`Unknown canvas node type: ${type}`);
  }
  return def;
}

export function nodeOf(graph: CanvasGraph, nodeId: string): CanvasNode | undefined {
  return graph.nodes.find((node) => node.id === nodeId);
}

const MEDIA_CATEGORIES = new Set(['generate', 'transform']);

export function producesMedia(graph: CanvasGraph, nodeId: string): boolean {
  const node = nodeOf(graph, nodeId);
  return !!node && hasNodeDef(node.type) && MEDIA_CATEGORIES.has(nodeDef(node.type).category);
}

export function compatible(a: CanvasSocketType, b: CanvasSocketType): boolean {
  return a === b || a === 'ANY' || b === 'ANY';
}

export function inputLinks(graph: CanvasGraph, nodeId: string, slot: number): CanvasLink[] {
  return graph.links.filter((link) => link.to.node === nodeId && link.to.slot === slot);
}

export function inputLink(
  graph: CanvasGraph,
  nodeId: string,
  slot: number,
): CanvasLink | undefined {
  return inputLinks(graph, nodeId, slot).at(-1);
}

export function slotLimit(slot: CanvasSlotDef | undefined): number {
  return slot?.limit ?? 1;
}

export function inputLimit(graph: CanvasGraph, endpoint: CanvasEndpoint): number {
  const node = nodeOf(graph, endpoint.node);
  return node ? slotLimit(nodeDef(node.type).inputs[endpoint.slot]) : 1;
}

export function inputFull(graph: CanvasGraph, endpoint: CanvasEndpoint): boolean {
  return inputLinks(graph, endpoint.node, endpoint.slot).length >= inputLimit(graph, endpoint);
}

export function outputLinks(graph: CanvasGraph, nodeId: string): CanvasLink[] {
  return graph.links.filter((link) => link.from.node === nodeId);
}

function slotType(
  graph: CanvasGraph,
  endpoint: { node: string; slot: number },
  side: 'inputs' | 'outputs',
): CanvasSocketType | undefined {
  const node = nodeOf(graph, endpoint.node);
  return node ? nodeDef(node.type)[side][endpoint.slot]?.type : undefined;
}

export function linkType(graph: CanvasGraph, link: CanvasLink): CanvasSocketType {
  const produced = slotType(graph, link.from, 'outputs');
  if (produced && produced !== 'ANY') {
    return produced;
  }
  return slotType(graph, link.to, 'inputs') ?? 'ANY';
}

export function widgetLabel(key: string): string {
  return key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .toLowerCase();
}

export function conditionMet(
  condition: CanvasCondition | undefined,
  values: Record<string, CanvasValue>,
): boolean {
  return !!condition && condition.values.includes(values[condition.key]);
}

export function widgetVisible(widget: CanvasWidgetDef, node: CanvasNode): boolean {
  return !widget.visibleWhen || conditionMet(widget.visibleWhen, node.values);
}

export function visibleWidgets(node: CanvasNode): CanvasWidgetDef[] {
  return nodeDef(node.type).widgets.filter((widget) => widgetVisible(widget, node));
}

export function slotOptional(slot: CanvasSlotDef | undefined, node: CanvasNode): boolean {
  return !!slot?.optional || conditionMet(slot?.optionalWhen, node.values);
}

export function usesFlow(node: CanvasNode): boolean {
  return node.values[ENGINE_KEY] === FLOW_ENGINE;
}

export function engineLabelsOf(node: CanvasNode): CanvasEngineLabels | null {
  return remoteEngineLabels(node.values[ENGINE_KEY]);
}

export function usesRemote(node: CanvasNode): boolean {
  return engineLabelsOf(node) !== null;
}

export function formatValue(widget: CanvasWidgetDef, value: CanvasValue): string {
  if (widget.type !== 'num') {
    return String(value);
  }
  const amount = Number(value);
  return widget.precision ? amount.toFixed(widget.precision) : String(Math.round(amount));
}

function clampNumber(widget: CanvasWidgetDef, raw: CanvasValue): CanvasValue {
  const parsed = typeof raw === 'number' ? raw : parseFloat(String(raw));
  if (!Number.isFinite(parsed)) {
    return widget.value;
  }
  const bounded = Math.min(widget.max ?? Infinity, Math.max(widget.min ?? -Infinity, parsed));
  const step = widget.step ?? 1;
  return Number((Math.round(bounded / step) * step).toFixed(widget.precision ?? 0));
}

function clampChoice(widget: CanvasWidgetDef, raw: CanvasValue): CanvasValue {
  const choice = String(raw);
  return widget.options && !widget.options.includes(choice) ? widget.value : choice;
}

export function clampValue(widget: CanvasWidgetDef, raw: CanvasValue): CanvasValue {
  if (widget.type === 'num') {
    return clampNumber(widget, raw);
  }
  if (widget.type === 'bool') {
    return raw === true || raw === 'true';
  }
  return widget.type === 'combo' ? clampChoice(widget, raw) : String(raw);
}

export function paletteMatches(
  def: CanvasNodeDef,
  query: string,
  pending: CanvasPendingLink | null,
  title = '',
): boolean {
  const needle = query.trim().toLowerCase();
  const haystack = `${title} ${def.type} ${def.category}`.toLowerCase();
  if (needle && !haystack.includes(needle)) {
    return false;
  }
  if (!pending) {
    return true;
  }
  const slots = pending.dir === 'out' ? def.inputs : def.outputs;
  return slots.some((slot) => compatible(pending.type, slot.type));
}

export function firstCompatibleSlot(
  slots: CanvasSlotDef[],
  type: CanvasSocketType,
  taken: (slot: number) => boolean,
): number {
  const candidates: number[] = [];
  slots.forEach((slot, index) => {
    if (compatible(type, slot.type)) {
      candidates.push(index);
    }
  });
  return candidates.find((index) => !taken(index)) ?? candidates[0] ?? -1;
}

export function reaches(graph: CanvasGraph, fromId: string, targetId: string): boolean {
  const seen = new Set<string>();
  const pending = [fromId];
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    if (id === targetId) {
      return true;
    }
    if (!seen.has(id)) {
      seen.add(id);
      pending.push(...outputLinks(graph, id).map((link) => link.to.node));
    }
  }
  return false;
}

export function affected(graph: CanvasGraph, ids: string[]): Set<string> {
  const hit = new Set<string>();
  const pending = [...ids];
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    if (!hit.has(id)) {
      hit.add(id);
      pending.push(...outputLinks(graph, id).map((link) => link.to.node));
    }
  }
  return hit;
}

function upstreamReady(
  graph: CanvasGraph,
  node: CanvasNode,
  seen: Map<string, boolean>,
  order: string[],
): boolean {
  const slots = nodeDef(node.type).inputs;
  let ready = true;
  for (let index = 0; index < slots.length; index++) {
    let fed = true;
    for (const link of inputLinks(graph, node.id, index)) {
      fed = collectRun(graph, link.from.node, seen, order) && fed;
    }
    ready = ready && (fed || slotOptional(slots[index], node));
  }
  return ready;
}

function collectRun(
  graph: CanvasGraph,
  id: string,
  seen: Map<string, boolean>,
  order: string[],
): boolean {
  const known = seen.get(id);
  if (known !== undefined) {
    return known;
  }
  const node = nodeOf(graph, id);
  const ready = !!node && node.enabled && upstreamReady(graph, node, seen, order);
  seen.set(id, ready);
  if (ready) {
    order.push(id);
  }
  return ready;
}

export function runOrder(graph: CanvasGraph): string[] {
  const order: string[] = [];
  const seen = new Map<string, boolean>();
  for (const node of graph.nodes) {
    if (nodeDef(node.type).category !== 'util') {
      collectRun(graph, node.id, seen, order);
    }
  }
  return order;
}

export function hasTextBody(def: CanvasNodeDef): boolean {
  return def.widgets.some((widget) => widget.key === 'text' && widget.type === 'text');
}

export function isRetryable(def: CanvasNodeDef): boolean {
  return def.category === 'generate' || def.category === 'transform';
}

function firstMissingSlot(graph: CanvasGraph, node: CanvasNode): number {
  return nodeDef(node.type).inputs.findIndex(
    (slot, index) => !slotOptional(slot, node) && !inputLink(graph, node.id, index),
  );
}

export function missingInputs(graph: CanvasGraph, order: string[]): CanvasMissingInput[] {
  const missing: CanvasMissingInput[] = [];
  for (const id of order) {
    const node = nodeOf(graph, id);
    const slot = node ? firstMissingSlot(graph, node) : -1;
    if (slot >= 0) {
      missing.push({ node: id, slot });
    }
  }
  return missing;
}

export interface CanvasResourceIssue {
  node: string;
  key: string;
}

function nodeResourceIssues(
  node: CanvasNode,
  resolves: (value: CanvasValue | undefined) => boolean,
): CanvasResourceIssue[] {
  return visibleWidgets(node)
    .filter((widget) => widget.type === 'resource' && !resolves(node.values[widget.key]))
    .map((widget) => ({ node: node.id, key: widget.key }));
}

export function unresolvedResources(
  graph: CanvasGraph,
  order: string[],
  resolves: (value: CanvasValue | undefined) => boolean,
): CanvasResourceIssue[] {
  const nodes = order.map((id) => nodeOf(graph, id)).filter((node) => node !== undefined);
  return nodes.flatMap((node) => nodeResourceIssues(node, resolves));
}

export function nextId(prefix: string, existing: string[]): string {
  let highest = 0;
  for (const id of existing) {
    const match = /^([a-z]+)(\d+)$/.exec(id);
    if (match && match[1] === prefix) {
      highest = Math.max(highest, Number(match[2]));
    }
  }
  return `${prefix}${highest + 1}`;
}

export function defaultValues(def: CanvasNodeDef): Record<string, CanvasValue> {
  const values: Record<string, CanvasValue> = {};
  for (const widget of def.widgets) {
    values[widget.key] = widget.value;
  }
  return values;
}

function isKnownNode(node: CanvasNode): boolean {
  return hasNodeDef(node.type);
}

function withDefaults(node: CanvasNode): CanvasNode {
  return {
    ...node,
    values: { ...defaultValues(nodeDef(node.type)), ...node.values },
    versions: node.versions ?? [],
    version: node.version ?? null,
  };
}

function hasSlot(
  nodes: CanvasNode[],
  endpoint: { node: string; slot: number },
  side: 'inputs' | 'outputs',
): boolean {
  const node = nodes.find((item) => item.id === endpoint.node);
  return node !== undefined && endpoint.slot < nodeDef(node.type)[side].length;
}

export function normalizeGraph(graph: CanvasGraph): CanvasGraph {
  const nodes = graph.nodes.filter(isKnownNode).map(withDefaults);
  const links = graph.links.filter(
    (link) => hasSlot(nodes, link.from, 'outputs') && hasSlot(nodes, link.to, 'inputs'),
  );
  return { ...graph, nodes, links, groups: graph.groups ?? [] };
}

export type CanvasLinkRejection = 'invalid' | 'loop' | null;

function endpointTypes(
  graph: CanvasGraph,
  from: { node: string; slot: number },
  to: { node: string; slot: number },
): [CanvasSocketType, CanvasSocketType] | null {
  const produced = slotType(graph, from, 'outputs');
  const accepted = slotType(graph, to, 'inputs');
  return produced && accepted ? [produced, accepted] : null;
}

export function linkRejection(
  graph: CanvasGraph,
  from: { node: string; slot: number },
  to: { node: string; slot: number },
): CanvasLinkRejection {
  const types = endpointTypes(graph, from, to);
  if (from.node === to.node || !types || !compatible(types[0], types[1])) {
    return 'invalid';
  }
  return reaches(graph, to.node, from.node) ? 'loop' : null;
}
