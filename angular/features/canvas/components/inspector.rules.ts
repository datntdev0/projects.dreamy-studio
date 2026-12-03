import { LanguageKey } from '@shared/language/language.models';

import { CanvasGraph, CanvasLink, CanvasNode, CanvasNodeDef } from '../canvas.models';
import { CanvasNodeStatus, CanvasResult, CanvasSlotDef, CanvasWidgetDef } from '../canvas.models';
import { flowProjectUrl, isFlowSource, remoteEngineLabels } from '../canvas.output';
import { hasTextBody, inputLinks, nodeDef, nodeOf, outputLinks } from '../canvas.rules';
import { slotOptional, visibleWidgets, widgetLabel } from '../canvas.rules';

export type InspectorTone =
  'default' | 'primary' | 'running' | 'success' | 'warning' | 'danger' | 'info';

export interface InspectorBadge {
  labelKey: LanguageKey;
  tone: InspectorTone;
}

export interface InspectorShortcut {
  labelKey: LanguageKey;
  capKey: LanguageKey;
}

export interface InspectorSource {
  id: string;
  text: string;
}

export interface InspectorIoRow {
  name: string;
  type: string;
  linked: boolean;
  text: string | null;
  sources: InspectorSource[];
  noteKey: LanguageKey;
  missing: boolean;
}

export interface InspectorParam {
  def: CanvasWidgetDef;
  label: string;
  text: string;
  checked: boolean;
}

export interface InspectorResultSource {
  nameKey: LanguageKey;
  model: string;
  aspect: string;
  generatedAt: string;
  url: string | null;
}

export interface InspectorGroupRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const SHORTCUTS: InspectorShortcut[] = [
  { labelKey: 'canvas.inspector.shortcut.run', capKey: 'canvas.inspector.cap.run' },
  { labelKey: 'canvas.inspector.shortcut.add', capKey: 'canvas.inspector.cap.add' },
  { labelKey: 'canvas.inspector.shortcut.box', capKey: 'canvas.inspector.cap.box' },
  { labelKey: 'canvas.inspector.shortcut.pan', capKey: 'canvas.inspector.cap.pan' },
  { labelKey: 'canvas.inspector.shortcut.delete', capKey: 'canvas.inspector.cap.delete' },
  { labelKey: 'canvas.inspector.shortcut.duplicate', capKey: 'canvas.inspector.cap.duplicate' },
  { labelKey: 'canvas.inspector.shortcut.copy', capKey: 'canvas.inspector.cap.copy' },
  { labelKey: 'canvas.inspector.shortcut.disable', capKey: 'canvas.inspector.cap.disable' },
  { labelKey: 'canvas.inspector.shortcut.collapse', capKey: 'canvas.inspector.cap.collapse' },
  { labelKey: 'canvas.inspector.shortcut.fit', capKey: 'canvas.inspector.cap.fit' },
  { labelKey: 'canvas.inspector.shortcut.save', capKey: 'canvas.inspector.cap.save' },
];

const STATUS_BADGES: Record<Exclude<CanvasNodeStatus, 'done'>, InspectorBadge> = {
  idle: { labelKey: 'canvas.inspector.status.idle', tone: 'default' },
  queued: { labelKey: 'canvas.inspector.status.queued', tone: 'default' },
  running: { labelKey: 'canvas.inspector.status.running', tone: 'running' },
  cached: { labelKey: 'canvas.inspector.status.cached', tone: 'success' },
  error: { labelKey: 'canvas.inspector.status.error', tone: 'danger' },
};

const DONE_BADGE: InspectorBadge = { labelKey: 'canvas.inspector.status.done', tone: 'success' };

const CHANGED_BADGE: InspectorBadge = {
  labelKey: 'canvas.inspector.status.changed',
  tone: 'warning',
};

const DISABLED_BADGE: InspectorBadge = {
  labelKey: 'canvas.inspector.status.disabled',
  tone: 'default',
};

const NOTE_OPTIONAL: LanguageKey = 'canvas.inspector.io.optional';
const NOTE_NOT_CONNECTED: LanguageKey = 'canvas.inspector.io.notConnected';
const NOTE_UNUSED: LanguageKey = 'canvas.inspector.io.unused';

const GENERATED_FORMAT: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' };

const GROUP_PAD_X = 20;
const GROUP_PAD_TOP = 50;
const GROUP_PAD_BOTTOM = 20;
const NODE_HEAD_HEIGHT = 30;
const NODE_SLOT_HEIGHT = 22;
const NODE_SLOTS_PAD = 8;
const NODE_NOTE_HEIGHT = 90;
const NODE_BODY_PAD = 12;

export function nodeBadge(node: CanvasNode): InspectorBadge {
  if (!node.enabled) {
    return DISABLED_BADGE;
  }
  if (node.status === 'done') {
    return node.dirty ? CHANGED_BADGE : DONE_BADGE;
  }
  return STATUS_BADGES[node.status];
}

export function inputRows(
  graph: CanvasGraph,
  node: CanvasNode,
  def: CanvasNodeDef,
): InspectorIoRow[] {
  return def.inputs.map((slot, index) => inputRow(graph, node, slot, index));
}

export function outputRows(
  graph: CanvasGraph,
  node: CanvasNode,
  def: CanvasNodeDef,
): InspectorIoRow[] {
  return def.outputs.map((slot, index) => outputRow(graph, node, slot, index));
}

export function paramRows(node: CanvasNode): InspectorParam[] {
  return visibleWidgets(node).map((widget) => paramRow(node, widget));
}

export function resultSource(
  result: CanvasResult | null,
  locale: string,
): InspectorResultSource | null {
  const source = result?.source;
  const labels = remoteEngineLabels(source?.engine);
  if (!source || !labels) {
    return null;
  }
  const generatedAt = source.generatedAt
    ? new Intl.DateTimeFormat(locale, GENERATED_FORMAT).format(source.generatedAt)
    : '';
  return {
    nameKey: labels.name,
    model: source.model,
    aspect: source.aspect,
    generatedAt,
    url: isFlowSource(source) ? flowProjectUrl(source) : null,
  };
}

export function selectionGroupRect(nodes: CanvasNode[]): InspectorGroupRect {
  const left = Math.min(...nodes.map((node) => node.x));
  const top = Math.min(...nodes.map((node) => node.y));
  const right = Math.max(...nodes.map((node) => node.x + nodeDef(node.type).width));
  const bottom = Math.max(...nodes.map((node) => node.y + estimatedHeight(node)));
  return {
    x: left - GROUP_PAD_X,
    y: top - GROUP_PAD_TOP,
    w: right - left + GROUP_PAD_X * 2,
    h: bottom - top + GROUP_PAD_TOP + GROUP_PAD_BOTTOM,
  };
}

function inputRow(
  graph: CanvasGraph,
  node: CanvasNode,
  slot: CanvasSlotDef,
  index: number,
): InspectorIoRow {
  const sources = inputLinks(graph, node.id, index).map((link) => sourceOf(graph, link));
  if (sources.length > 0) {
    return ioRow(slot, { text: null, sources, noteKey: NOTE_OPTIONAL, missing: false });
  }
  const optional = slotOptional(slot, node);
  const noteKey = optional ? NOTE_OPTIONAL : NOTE_NOT_CONNECTED;
  return ioRow(slot, { text: null, sources, noteKey, missing: !optional });
}

function sourceOf(graph: CanvasGraph, link: CanvasLink): InspectorSource {
  const source = nodeOf(graph, link.from.node);
  const output = source ? nodeDef(source.type).outputs[link.from.slot] : undefined;
  return { id: link.from.node, text: `${source?.title ?? ''} · ${output?.name ?? ''}` };
}

function outputRow(
  graph: CanvasGraph,
  node: CanvasNode,
  slot: CanvasSlotDef,
  index: number,
): InspectorIoRow {
  const links = outputLinks(graph, node.id).filter((link) => link.from.slot === index);
  const titles = links.map((link) => nodeOf(graph, link.to.node)?.title ?? '');
  const text = titles.length > 0 ? titles.join(', ') : null;
  return ioRow(slot, { text, sources: [], noteKey: NOTE_UNUSED, missing: false });
}

function ioRow(
  slot: CanvasSlotDef,
  rest: Pick<InspectorIoRow, 'text' | 'sources' | 'noteKey' | 'missing'>,
): InspectorIoRow {
  const linked = rest.text !== null || rest.sources.length > 0;
  return { name: slot.name, type: slot.type, linked, ...rest };
}

function paramRow(node: CanvasNode, widget: CanvasWidgetDef): InspectorParam {
  const value = node.values[widget.key] ?? widget.value;
  return {
    def: widget,
    label: widgetLabel(widget.key),
    text: String(value),
    checked: value === true,
  };
}

function estimatedHeight(node: CanvasNode): number {
  if (node.collapsed) {
    return NODE_HEAD_HEIGHT;
  }
  const def = nodeDef(node.type);
  const slots = Math.max(def.inputs.length, def.outputs.length) * NODE_SLOT_HEIGHT;
  const note = hasTextBody(def) ? NODE_NOTE_HEIGHT : 0;
  return NODE_HEAD_HEIGHT + NODE_SLOTS_PAD + slots + note + NODE_BODY_PAD;
}
