import { inject, Injectable, signal } from '@angular/core';

import { NodeMove } from '../canvas.edit';
import { CanvasPendingLink, CanvasSocketType, CanvasView } from '../canvas.models';
import { compatible, inputLink, nodeDef } from '../canvas.rules';
import { CanvasService } from '../canvas.service';
import { CanvasActions } from './canvas.actions';
import {
  groupRect,
  Point,
  Rect,
  rectBetween,
  rectsOverlap,
  SocketDirection,
  worldRect,
} from './canvas.geometry';
import { CanvasSurface } from './canvas.surface';

interface PanDrag {
  kind: 'pan';
  start: Point;
  origin: CanvasView;
  moved: boolean;
  clear: boolean;
}

interface BoxDrag {
  kind: 'box';
  origin: Point;
  base: string[];
}

interface NodesDrag {
  kind: 'nodes';
  origin: Point;
  starts: NodeMove[];
  moves: NodeMove[];
  moved: boolean;
}

interface GroupDrag {
  kind: 'group' | 'resize';
  id: string;
  origin: Point;
  rect: Rect;
  starts: NodeMove[];
  moves: NodeMove[];
  patch: Partial<Rect>;
  moved: boolean;
}

interface LinkDrag {
  kind: 'link';
  pending: CanvasPendingLink;
}

type Drag = PanDrag | BoxDrag | NodesDrag | GroupDrag | LinkDrag;

const IGNORED_TARGETS = '.cv-pal, .cv-zoom, .gp input';
const NODE_CONTROLS = '.nd-col, .nd-del, .w, .w-text';
const PAN_THRESHOLD = 3;
const MOVE_THRESHOLD = 2;
const MIN_GROUP_WIDTH = 160;
const MIN_GROUP_HEIGHT = 80;

@Injectable()
export class CanvasInteractions {
  private readonly surface = inject(CanvasSurface);
  private readonly service = inject(CanvasService);
  private readonly actions = inject(CanvasActions);
  private readonly moveListener = this.move.bind(this);
  private readonly upListener = this.up.bind(this);
  private readonly cancelListener = this.end.bind(this);
  private drag: Drag | null = null;

  readonly box = signal<Rect | null>(null);
  readonly panning = signal(false);

  local(event: MouseEvent): Point {
    const rect = this.surface.viewportRect();
    return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
  }

  down(event: PointerEvent): void {
    const target = event.target;
    if (!(target instanceof Element) || target.closest(IGNORED_TARGETS)) {
      return;
    }
    this.surface.viewport?.focus({ preventScroll: true });
    const point = this.local(event);
    if (event.button === 1 || (event.button === 0 && this.surface.space())) {
      event.preventDefault();
      this.startPan(event, false);
    } else if (event.button === 0) {
      this.dispatchDown(event, target, point);
    }
  }

  private dispatchDown(event: PointerEvent, target: Element, point: Point): void {
    const socket = target.closest<HTMLElement>('.sk');
    const node = target.closest<HTMLElement>('.nd');
    const group = target.closest<HTMLElement>('.gp');
    if (socket) {
      this.startLink(socket, point);
    } else if (target.closest('.lk-mid')) {
      return;
    } else if (node) {
      this.downOnNode(event, target, node, point);
    } else if (group && target.closest('.gp-rs')) {
      this.startGroup('resize', group, point);
    } else if (group && target.closest('.gp-head')) {
      this.startGroup('group', group, point);
    } else if (isAdditive(event)) {
      this.startBox(event, point);
    } else {
      this.startPan(event, true);
    }
  }

  private begin(drag: Drag): void {
    this.drag = drag;
    window.addEventListener('pointermove', this.moveListener);
    window.addEventListener('pointerup', this.upListener);
    window.addEventListener('pointercancel', this.cancelListener);
  }

  private end(): void {
    this.drag = null;
    window.removeEventListener('pointermove', this.moveListener);
    window.removeEventListener('pointerup', this.upListener);
    window.removeEventListener('pointercancel', this.cancelListener);
    this.panning.set(false);
    this.box.set(null);
    this.surface.linking.set(null);
    this.surface.hot.set(null);
  }

  private move(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag) {
      return;
    }
    const point = this.local(event);
    switch (drag.kind) {
      case 'pan':
        this.movePan(drag, event);
        break;
      case 'nodes':
        this.moveNodes(drag, point);
        break;
      case 'box':
        this.moveBox(drag, point);
        break;
      case 'link':
        this.moveLink(drag, event, point);
        break;
      default:
        this.moveGroup(drag, point);
    }
  }

  private up(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag) {
      return;
    }
    this.end();
    switch (drag.kind) {
      case 'pan':
        this.finishPan(drag);
        break;
      case 'nodes':
        this.finishNodes(drag);
        break;
      case 'link':
        this.finishLink(drag, event);
        break;
      case 'box':
        break;
      default:
        this.finishGroup(drag);
    }
  }

  private startPan(event: PointerEvent, clear: boolean): void {
    this.begin({
      kind: 'pan',
      start: { x: event.clientX, y: event.clientY },
      origin: this.surface.view(),
      moved: false,
      clear,
    });
    this.panning.set(true);
  }

  private movePan(drag: PanDrag, event: PointerEvent): void {
    const dx = event.clientX - drag.start.x;
    const dy = event.clientY - drag.start.y;
    drag.moved = drag.moved || Math.abs(dx) + Math.abs(dy) > PAN_THRESHOLD;
    this.surface.view.set({ ...drag.origin, x: drag.origin.x + dx, y: drag.origin.y + dy });
  }

  private finishPan(drag: PanDrag): void {
    if (drag.clear && !drag.moved) {
      this.actions.clearSelection();
    }
  }

  private startBox(event: PointerEvent, point: Point): void {
    const base = event.shiftKey ? this.surface.selectionIds() : [];
    this.begin({ kind: 'box', origin: point, base });
    this.box.set({ ...point, w: 0, h: 0 });
  }

  private moveBox(drag: BoxDrag, point: Point): void {
    const rect = rectBetween(drag.origin, point);
    const area = worldRect(this.surface.view(), rect);
    const hits = this.surface
      .nodes()
      .filter((node) => rectsOverlap(area, this.surface.rectOf(node)))
      .map((node) => node.id);
    this.box.set(rect);
    this.service.select(this.surface.projectId(), [...new Set([...drag.base, ...hits])]);
  }

  private downOnNode(
    event: PointerEvent,
    target: Element,
    element: HTMLElement,
    point: Point,
  ): void {
    const id = element.dataset['id'];
    if (!id) {
      return;
    }
    const control = !!target.closest(NODE_CONTROLS);
    if (!control) {
      this.surface.front.set(id);
    }
    this.pickNode(id, isAdditive(event));
    if (!control && this.surface.selection().has(id)) {
      this.begin({
        kind: 'nodes',
        origin: point,
        starts: this.placements(this.surface.selectionIds()),
        moves: [],
        moved: false,
      });
    }
  }

  private pickNode(id: string, additive: boolean): void {
    const projectId = this.surface.projectId();
    if (additive) {
      this.service.toggleSelect(projectId, id);
    } else if (!this.surface.selection().has(id)) {
      this.service.select(projectId, [id]);
    }
  }

  private placements(ids: string[]): NodeMove[] {
    const moves: NodeMove[] = [];
    for (const id of ids) {
      const node = this.surface.nodeById(id);
      if (node) {
        moves.push({ id, x: node.x, y: node.y });
      }
    }
    return moves;
  }

  private shifted(starts: NodeMove[], dx: number, dy: number): NodeMove[] {
    return starts.map((start) => ({ id: start.id, x: start.x + dx, y: start.y + dy }));
  }

  private delta(origin: Point, point: Point): Point {
    const scale = this.surface.view().scale;
    return { x: (point.x - origin.x) / scale, y: (point.y - origin.y) / scale };
  }

  private moveNodes(drag: NodesDrag, point: Point): void {
    const delta = this.delta(drag.origin, point);
    drag.moved = drag.moved || Math.abs(delta.x) + Math.abs(delta.y) > MOVE_THRESHOLD;
    drag.moves = this.shifted(drag.starts, delta.x, delta.y);
    this.service.moveNodes(this.surface.projectId(), drag.moves, false);
  }

  private finishNodes(drag: NodesDrag): void {
    if (drag.moved) {
      this.service.moveNodes(this.surface.projectId(), drag.moves, true);
    }
  }

  private startGroup(kind: 'group' | 'resize', element: HTMLElement, point: Point): void {
    const group = this.surface.groupById(element.dataset['g'] ?? '');
    if (!group) {
      return;
    }
    const inside = kind === 'group' ? this.placements(this.actions.insideGroup(group.id)) : [];
    this.begin({
      kind,
      id: group.id,
      origin: point,
      rect: groupRect(group),
      starts: inside,
      moves: [],
      patch: {},
      moved: false,
    });
  }

  private moveGroup(drag: GroupDrag, point: Point): void {
    const delta = this.delta(drag.origin, point);
    const projectId = this.surface.projectId();
    drag.moved = true;
    drag.patch =
      drag.kind === 'group' ? this.dragPatch(drag, delta) : this.resizePatch(drag, delta);
    drag.moves = this.shifted(drag.starts, delta.x, delta.y);
    this.service.updateGroup(projectId, drag.id, drag.patch, false);
    if (drag.moves.length) {
      this.service.moveNodes(projectId, drag.moves, false);
    }
  }

  private dragPatch(drag: GroupDrag, delta: Point): Partial<Rect> {
    return { x: drag.rect.x + delta.x, y: drag.rect.y + delta.y };
  }

  private resizePatch(drag: GroupDrag, delta: Point): Partial<Rect> {
    return {
      w: Math.max(MIN_GROUP_WIDTH, drag.rect.w + delta.x),
      h: Math.max(MIN_GROUP_HEIGHT, drag.rect.h + delta.y),
    };
  }

  private finishGroup(drag: GroupDrag): void {
    if (!drag.moved) {
      return;
    }
    const projectId = this.surface.projectId();
    this.service.updateGroup(projectId, drag.id, drag.patch, true);
    if (drag.moves.length) {
      this.service.moveNodes(projectId, drag.moves, true);
    }
  }

  private startLink(socket: HTMLElement, point: Point): void {
    const pending = this.pendingFrom(socket);
    if (pending) {
      this.begin({ kind: 'link', pending });
      this.surface.linking.set({ pending, cursor: this.surface.toWorld(point) });
    }
  }

  private pendingFrom(socket: HTMLElement): CanvasPendingLink | null {
    const node = socket.dataset['node'] ?? '';
    const slot = Number(socket.dataset['slot']);
    const direction = socket.dataset['dir'] as SocketDirection;
    const graph = this.surface.graph();
    const existing = direction === 'in' && graph ? inputLink(graph, node, slot) : undefined;
    if (existing) {
      this.service.unlink(this.surface.projectId(), existing.id);
      return this.outputPending(existing.from.node, existing.from.slot);
    }
    return { dir: direction, node, slot, type: socket.dataset['type'] as CanvasSocketType };
  }

  private outputPending(node: string, slot: number): CanvasPendingLink | null {
    const source = this.surface.nodeById(node);
    const type = source ? nodeDef(source.type).outputs[slot]?.type : undefined;
    return type ? { dir: 'out', node, slot, type } : null;
  }

  private moveLink(drag: LinkDrag, event: PointerEvent, point: Point): void {
    this.surface.linking.set({ pending: drag.pending, cursor: this.surface.toWorld(point) });
    const socket = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>('.sk.is-ok');
    this.surface.hot.set(
      socket
        ? {
            node: socket.dataset['node'] ?? '',
            dir: socket.dataset['dir'] as SocketDirection,
            slot: Number(socket.dataset['slot']),
          }
        : null,
    );
  }

  private finishLink(drag: LinkDrag, event: PointerEvent): void {
    const pending = drag.pending;
    const hit = document.elementFromPoint(event.clientX, event.clientY);
    const socket = hit?.closest<HTMLElement>('.sk');
    const node = hit?.closest<HTMLElement>('.nd');
    const overCanvas = !!hit?.closest('.cv-vp') && !hit.closest('.cv-float');
    if (socket && this.acceptsSocket(socket, pending)) {
      this.actions.linkToSocket(
        pending,
        socket.dataset['node'] ?? '',
        Number(socket.dataset['slot']),
      );
    } else if (node && node.dataset['id'] !== pending.node) {
      this.actions.linkToNode(pending, node.dataset['id'] ?? '', true);
    } else if (overCanvas && !node) {
      this.surface.openPalette(this.local(event), pending);
    }
  }

  private acceptsSocket(socket: HTMLElement, pending: CanvasPendingLink): boolean {
    const type = socket.dataset['type'] as CanvasSocketType;
    return (
      socket.dataset['dir'] !== pending.dir &&
      socket.dataset['node'] !== pending.node &&
      compatible(pending.type, type)
    );
  }
}

function isAdditive(event: PointerEvent): boolean {
  return event.shiftKey || event.ctrlKey || event.metaKey;
}
