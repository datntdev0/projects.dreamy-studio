import { CanvasGroup, CanvasNode, CanvasView } from '../canvas.models';

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  w: number;
  h: number;
}

export interface Rect extends Point, Size {}

export interface LinkPath {
  d: string;
  mx: number;
  my: number;
}

export interface NodeMetrics extends Size {
  inputs: Point[];
  outputs: Point[];
}

export type SocketDirection = 'in' | 'out';

export const MIN_SCALE = 0.2;
export const MAX_SCALE = 2;
export const FIT_MAX_SCALE = 1.2;
export const INITIAL_MIN_SCALE = 0.6;
export const ZOOM_STEP = 1.2;
export const WHEEL_SENSITIVITY = 0.0015;
export const GRID_SIZE = 20;
export const MAJOR_GRID_FACTOR = 5;
export const SNAP_SIZE = 10;

const FIT_PADDING = 80;
const INITIAL_MARGIN: Point = { x: 24, y: 40 };
const FALLBACK_SIZE: Size = { w: 260, h: 120 };
const FALLBACK_SOCKET_Y = 16;
const HEADER_HEIGHT = 30;
const SPLINE_MIN_REACH = 50;
const GROUP_PADDING: Rect = { x: -20, y: -50, w: 40, h: 70 };

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function snapValue(value: number, enabled: boolean): number {
  return enabled ? Math.round(value / SNAP_SIZE) * SNAP_SIZE : value;
}

export function snapPoint(point: Point, enabled: boolean): Point {
  return { x: snapValue(point.x, enabled), y: snapValue(point.y, enabled) };
}

export function nodeRect(node: CanvasNode, metrics: NodeMetrics | undefined): Rect {
  const size = metrics ?? FALLBACK_SIZE;
  return { x: node.x, y: node.y, w: size.w, h: size.h };
}

export function socketPoint(
  node: CanvasNode,
  metrics: NodeMetrics | undefined,
  direction: SocketDirection,
  slot: number,
): Point {
  const measured = direction === 'in' ? metrics?.inputs[slot] : metrics?.outputs[slot];
  if (measured && !node.collapsed) {
    return { x: node.x + measured.x, y: node.y + measured.y };
  }
  const width = metrics?.w ?? FALLBACK_SIZE.w;
  return { x: node.x + (direction === 'out' ? width : 0), y: node.y + FALLBACK_SOCKET_Y };
}

export function linkPath(from: Point, to: Point): LinkPath {
  const reach = Math.max(SPLINE_MIN_REACH, Math.abs(to.x - from.x) * 0.5);
  const c1 = from.x + reach;
  const c2 = to.x - reach;
  return {
    d: `M${from.x},${from.y} C${c1},${from.y} ${c2},${to.y} ${to.x},${to.y}`,
    mx: 0.125 * from.x + 0.375 * c1 + 0.375 * c2 + 0.125 * to.x,
    my: (from.y + to.y) / 2,
  };
}

export function boundsOf(rects: Rect[]): Rect | null {
  if (!rects.length) {
    return null;
  }
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.w));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.h));
  return { x: left, y: top, w: right - left, h: bottom - top };
}

export function groupRectAround(bounds: Rect): Rect {
  return {
    x: bounds.x + GROUP_PADDING.x,
    y: bounds.y + GROUP_PADDING.y,
    w: bounds.w + GROUP_PADDING.w,
    h: bounds.h + GROUP_PADDING.h,
  };
}

export function groupRect(group: CanvasGroup): Rect {
  return { x: group.x, y: group.y, w: group.w, h: group.h };
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function nodeInsideRect(rect: Rect, node: Rect): boolean {
  return (
    node.x >= rect.x &&
    node.y >= rect.y &&
    node.x + node.w <= rect.x + rect.w + 1 &&
    node.y + HEADER_HEIGHT <= rect.y + rect.h
  );
}

export function rectBetween(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x),
    h: Math.abs(a.y - b.y),
  };
}

export function toWorld(view: CanvasView, point: Point): Point {
  return { x: (point.x - view.x) / view.scale, y: (point.y - view.y) / view.scale };
}

export function worldRect(view: CanvasView, screen: Rect): Rect {
  const origin = toWorld(view, screen);
  return { x: origin.x, y: origin.y, w: screen.w / view.scale, h: screen.h / view.scale };
}

export function zoomAround(view: CanvasView, scale: number, anchor: Point): CanvasView {
  const next = clamp(scale, MIN_SCALE, MAX_SCALE);
  const world = toWorld(view, anchor);
  return { scale: next, x: anchor.x - world.x * next, y: anchor.y - world.y * next };
}

export function fitView(bounds: Rect, size: Size): CanvasView {
  const reach = Math.min((size.w - FIT_PADDING) / bounds.w, (size.h - FIT_PADDING) / bounds.h);
  const scale = clamp(reach, MIN_SCALE, FIT_MAX_SCALE);
  return {
    scale,
    x: (size.w - bounds.w * scale) / 2 - bounds.x * scale,
    y: (size.h - bounds.h * scale) / 2 - bounds.y * scale,
  };
}

export function initialView(bounds: Rect, size: Size): CanvasView {
  const fitted = fitView(bounds, size);
  if (fitted.scale >= INITIAL_MIN_SCALE) {
    return fitted;
  }
  return {
    scale: INITIAL_MIN_SCALE,
    x: INITIAL_MARGIN.x - bounds.x * INITIAL_MIN_SCALE,
    y: INITIAL_MARGIN.y - bounds.y * INITIAL_MIN_SCALE,
  };
}

export function centerOn(view: CanvasView, rect: Rect, size: Size): CanvasView {
  return {
    scale: view.scale,
    x: size.w / 2 - (rect.x + rect.w / 2) * view.scale,
    y: size.h / 2 - (rect.y + rect.h / 2) * view.scale,
  };
}

export function sameMetrics(a: NodeMetrics | undefined, b: NodeMetrics): boolean {
  return (
    !!a &&
    Math.abs(a.w - b.w) < 0.5 &&
    Math.abs(a.h - b.h) < 0.5 &&
    samePoints(a.inputs, b.inputs) &&
    samePoints(a.outputs, b.outputs)
  );
}

function samePoints(a: Point[], b: Point[]): boolean {
  return a.length === b.length && a.every((point, index) => near(point, b[index]));
}

function near(a: Point | undefined, b: Point | undefined): boolean {
  if (!a || !b) {
    return a === b;
  }
  return Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5;
}
