import { computed, inject, Injectable, Signal, signal } from '@angular/core';

import {
  CanvasGraph,
  CanvasGroup,
  CanvasLink,
  CanvasNode,
  CanvasPendingLink,
  CanvasState,
  CanvasView,
} from '../canvas.models';
import { CanvasService } from '../canvas.service';
import {
  boundsOf,
  centerOn,
  clamp,
  fitView,
  groupRect,
  initialView,
  NodeMetrics,
  nodeRect,
  Point,
  Rect,
  sameMetrics,
  Size,
  SocketDirection,
  toWorld,
  ZOOM_STEP,
  zoomAround,
} from './canvas.geometry';

export interface PaletteRequest {
  world: Point;
  screen: Point;
  pending: CanvasPendingLink | null;
}

export type MenuKind = 'canvas' | 'node' | 'group';

export interface MenuRequest {
  kind: MenuKind;
  targetId: string | null;
  client: Point;
  world: Point;
  local: Point;
}

export interface HotSocket {
  node: string;
  dir: SocketDirection;
  slot: number;
}

export interface TempLink {
  pending: CanvasPendingLink;
  cursor: Point;
}

export type ZoomStep = -1 | 0 | 1;

const NO_NODES: CanvasNode[] = [];
const NO_LINKS: CanvasLink[] = [];
const NO_GROUPS: CanvasGroup[] = [];
const NO_IDS: string[] = [];
const PALETTE_WIDTH = 330;
const PALETTE_HEIGHT = 400;
const PALETTE_MARGIN = { x: 8, y: 4 };
const CENTER_OFFSET: Point = { x: 140, y: 160 };

@Injectable()
export class CanvasSurface {
  private readonly service = inject(CanvasService);
  private readonly source = signal<Signal<number>>(signal(0));

  readonly projectId = computed(this.readProject.bind(this));
  readonly state = computed(this.readState.bind(this));
  readonly graph = computed(this.readGraph.bind(this));
  readonly nodes = computed(this.readNodes.bind(this));
  readonly links = computed(this.readLinks.bind(this));
  readonly groups = computed(this.readGroups.bind(this));
  readonly selectionIds = computed(this.readSelection.bind(this));
  readonly selection = computed(this.buildSelectionSet.bind(this));
  readonly snap = computed(this.readSnap.bind(this));
  readonly running = computed(this.readRunning.bind(this));

  readonly view = signal<CanvasView>({ x: 0, y: 0, scale: 0.8 });
  readonly size = signal<Size>({ w: 0, h: 0 });
  readonly metrics = signal<Record<string, NodeMetrics>>({});
  readonly palette = signal<PaletteRequest | null>(null);
  readonly menu = signal<MenuRequest | null>(null);
  readonly renamingGroup = signal<string | null>(null);
  readonly front = signal<string | null>(null);
  readonly space = signal(false);
  readonly linking = signal<TempLink | null>(null);
  readonly hot = signal<HotSocket | null>(null);

  pointer: Point = { x: 200, y: 200 };
  viewport: HTMLElement | null = null;

  attach(projectId: Signal<number>): void {
    this.source.set(projectId);
  }

  viewportRect(): DOMRect | null {
    return this.viewport?.getBoundingClientRect() ?? null;
  }

  nodeById(id: string): CanvasNode | undefined {
    return this.nodes().find((node) => node.id === id);
  }

  groupById(id: string): CanvasGroup | undefined {
    return this.groups().find((group) => group.id === id);
  }

  rectOf(node: CanvasNode): Rect {
    return nodeRect(node, this.metrics()[node.id]);
  }

  setMetrics(id: string, metrics: NodeMetrics): void {
    if (!sameMetrics(this.metrics()[id], metrics)) {
      this.metrics.update((current) => ({ ...current, [id]: metrics }));
    }
  }

  dropMetrics(id: string): void {
    this.metrics.update(omit.bind(null, id));
  }

  toWorld(point: Point): Point {
    return toWorld(this.view(), point);
  }

  viewCenter(): Point {
    const size = this.size();
    return { x: size.w / 2 - CENTER_OFFSET.x, y: size.h / 2 - CENTER_OFFSET.y };
  }

  zoomAt(scale: number, anchor: Point): void {
    this.view.set(zoomAround(this.view(), scale, anchor));
  }

  zoomStep(step: ZoomStep): void {
    const size = this.size();
    const scale = step === 0 ? 1 : this.view().scale * (step > 0 ? ZOOM_STEP : 1 / ZOOM_STEP);
    this.zoomAt(scale, { x: size.w / 2, y: size.h / 2 });
  }

  fit(onlySelection: boolean): void {
    const bounds = this.fitBounds(onlySelection);
    if (bounds && this.size().w > 0) {
      this.view.set(fitView(bounds, this.size()));
    }
  }

  fitInitially(): void {
    const saved = this.state()?.view;
    if (saved) {
      this.view.set(saved);
      return;
    }
    const bounds = this.fitBounds(false);
    if (bounds) {
      this.view.set(initialView(bounds, this.size()));
    }
  }

  focusNode(id: string): void {
    const node = this.nodeById(id);
    if (node) {
      this.view.set(centerOn(this.view(), this.rectOf(node), this.size()));
    }
  }

  openPalette(screen: Point, pending: CanvasPendingLink | null, anchor: Point = screen): void {
    const size = this.size();
    this.menu.set(null);
    this.palette.set({
      world: this.toWorld(screen),
      screen: {
        x: clamp(anchor.x, PALETTE_MARGIN.x, size.w - PALETTE_WIDTH),
        y: clamp(anchor.y, PALETTE_MARGIN.y, size.h - PALETTE_HEIGHT),
      },
      pending,
    });
  }

  private fitBounds(onlySelection: boolean): Rect | null {
    const selected = this.selectionIds();
    if (onlySelection && selected.length) {
      return boundsOf(this.rectsOf(selected));
    }
    const nodes = this.nodes().map(this.rectOf.bind(this));
    return boundsOf([...nodes, ...this.groups().map(groupRect)]);
  }

  rectsOf(ids: string[]): Rect[] {
    const nodes = ids.map(this.nodeById.bind(this));
    return nodes.filter((node) => !!node).map(this.rectOf.bind(this));
  }

  private readProject(): number {
    return this.source()();
  }

  private readState(): CanvasState | null {
    return this.service.stateOf(this.projectId());
  }

  private readGraph(): CanvasGraph | null {
    return this.state()?.graph ?? null;
  }

  private readNodes(): CanvasNode[] {
    return this.graph()?.nodes ?? NO_NODES;
  }

  private readLinks(): CanvasLink[] {
    return this.graph()?.links ?? NO_LINKS;
  }

  private readGroups(): CanvasGroup[] {
    return this.graph()?.groups ?? NO_GROUPS;
  }

  private readSelection(): string[] {
    return this.state()?.selection ?? NO_IDS;
  }

  private buildSelectionSet(): Set<string> {
    return new Set(this.selectionIds());
  }

  private readSnap(): boolean {
    return this.state()?.snap ?? true;
  }

  private readRunning(): boolean {
    return !!this.state()?.run;
  }
}

function omit(id: string, current: Record<string, NodeMetrics>): Record<string, NodeMetrics> {
  const next = { ...current };
  delete next[id];
  return next;
}
