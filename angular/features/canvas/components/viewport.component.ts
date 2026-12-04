import {
  afterNextRender,
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  untracked,
  viewChild,
} from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { CanvasGroup, CanvasLink, CanvasNode, CanvasSocketType } from '../canvas.models';
import { linkType } from '../canvas.rules';
import { CanvasService } from '../canvas.service';
import { CanvasActions } from './canvas.actions';
import {
  GRID_SIZE,
  linkPath,
  MAJOR_GRID_FACTOR,
  Point,
  socketPoint,
  WHEEL_SENSITIVITY,
} from './canvas.geometry';
import { CanvasInteractions } from './canvas.interactions';
import { CanvasSurface, MenuKind } from './canvas.surface';
import { CanvasNodeView } from './node.component';
import { CanvasPalette } from './palette.component';

interface LinkView {
  id: string;
  d: string;
  mx: number;
  my: number;
  type: CanvasSocketType;
  classes: string;
}

interface TempLinkView {
  d: string;
  classes: string;
}

const WHEEL_IGNORED = '.cv-pal, textarea';
const DOUBLE_CLICK_IGNORED = '.nd, .cv-float, .cv-pal, .lk-mid';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-canvas-viewport',
  host: { class: 'contents' },
  imports: [Icon, CoreModule, CanvasNodeView, CanvasPalette],
  providers: [CanvasInteractions],
  templateUrl: './viewport.component.html',
})
export class CanvasViewport {
  protected readonly surface = inject(CanvasSurface);
  protected readonly interactions = inject(CanvasInteractions);
  protected readonly actions = inject(CanvasActions);
  private readonly service = inject(CanvasService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly root = viewChild.required<ElementRef<HTMLElement>>('root');
  private readonly renameInput = viewChild<ElementRef<HTMLInputElement>>('rename');
  private fittedProject: number | null = null;
  private handledFocus = 0;
  private renameCancelled = false;

  readonly worldTransform = computed(this.buildWorldTransform.bind(this));
  readonly gridSize = computed(this.buildGridSize.bind(this));
  readonly gridPosition = computed(this.buildGridPosition.bind(this));
  readonly zoomLabel = computed(this.buildZoomLabel.bind(this));
  readonly links = computed(this.buildLinks.bind(this));
  readonly tempLink = computed(this.buildTempLink.bind(this));

  constructor() {
    afterNextRender(this.attach.bind(this));
    effect(this.fitInitially.bind(this));
    effect(this.followFocusRequest.bind(this));
    afterRenderEffect(this.focusRename.bind(this));
  }

  onWheel(event: WheelEvent): void {
    const target = event.target;
    if (target instanceof Element && target.closest(WHEEL_IGNORED)) {
      return;
    }
    event.preventDefault();
    const scale = this.surface.view().scale * Math.exp(-event.deltaY * WHEEL_SENSITIVITY);
    this.surface.zoomAt(scale, this.interactions.local(event));
  }

  onDoubleClick(event: MouseEvent): void {
    const target = event.target;
    if (!(target instanceof Element) || target.closest(DOUBLE_CLICK_IGNORED)) {
      return;
    }
    const head = target.closest<HTMLElement>('.gp-head');
    if (head) {
      this.surface.renamingGroup.set(head.closest<HTMLElement>('.gp')?.dataset['g'] ?? null);
    } else {
      this.surface.openPalette(this.interactions.local(event), null);
    }
  }

  onContextMenu(event: MouseEvent): void {
    event.preventDefault();
    const target = event.target;
    const local = this.interactions.local(event);
    const node = target instanceof Element ? target.closest<HTMLElement>('.nd') : null;
    const group = target instanceof Element ? target.closest<HTMLElement>('.gp') : null;
    const targetId = node?.dataset['id'] ?? group?.dataset['g'] ?? null;
    const kind: MenuKind = node ? 'node' : group ? 'group' : 'canvas';
    if (node && targetId && !this.surface.selection().has(targetId)) {
      this.service.select(this.surface.projectId(), [targetId]);
    }
    this.surface.palette.set(null);
    this.surface.menu.set({
      kind,
      targetId,
      local,
      client: { x: event.clientX, y: event.clientY },
      world: this.surface.toWorld(local),
    });
  }

  commitRename(group: CanvasGroup, event: Event): void {
    const title = (event.target as HTMLInputElement).value.trim();
    const cancelled = this.renameCancelled;
    this.renameCancelled = false;
    this.surface.renamingGroup.set(null);
    if (!cancelled && title && title !== group.title) {
      this.service.updateGroup(this.surface.projectId(), group.id, { title }, true);
    }
  }

  renameKey(event: KeyboardEvent): void {
    if (event.key === 'Enter' || event.key === 'Escape') {
      this.renameCancelled = event.key === 'Escape';
      (event.target as HTMLInputElement).blur();
    }
  }

  unlink(link: LinkView): void {
    this.actions.unlink(link.id);
  }

  private attach(): void {
    const element = this.root().nativeElement;
    this.surface.viewport = element;
    element.addEventListener('pointermove', this.trackPointer.bind(this));
    const observer = new ResizeObserver(this.measure.bind(this));
    observer.observe(element);
    this.destroyRef.onDestroy(this.release.bind(this, observer));
    this.measure();
  }

  private release(observer: ResizeObserver): void {
    observer.disconnect();
    this.surface.viewport = null;
  }

  private trackPointer(event: PointerEvent): void {
    this.surface.pointer = this.interactions.local(event);
  }

  private measure(): void {
    const element = this.root().nativeElement;
    this.surface.size.set({ w: element.clientWidth, h: element.clientHeight });
  }

  private fitInitially(): void {
    const graph = this.surface.graph();
    const size = this.surface.size();
    const metrics = this.surface.metrics();
    const measured = !!graph && graph.nodes.every((node) => !!metrics[node.id]);
    const projectId = this.surface.projectId();
    if (graph && measured && size.w > 0 && this.fittedProject !== projectId) {
      this.fittedProject = projectId;
      untracked(this.surface.fitInitially.bind(this.surface));
    }
  }

  private followFocusRequest(): void {
    const request = this.service.focusRequest();
    if (
      request &&
      request.projectId === this.surface.projectId() &&
      request.seq !== this.handledFocus
    ) {
      this.handledFocus = request.seq;
      untracked(this.surface.focusNode.bind(this.surface, request.nodeId));
    }
  }

  private focusRename(): void {
    const element = this.renameInput()?.nativeElement;
    if (element) {
      element.focus();
      element.select();
    }
  }

  private buildWorldTransform(): string {
    const view = this.surface.view();
    return `translate(${view.x}px,${view.y}px) scale(${view.scale})`;
  }

  private buildGridSize(): string {
    const cell = GRID_SIZE * this.surface.view().scale;
    return `${cell}px ${cell}px, ${cell * MAJOR_GRID_FACTOR}px ${cell * MAJOR_GRID_FACTOR}px`;
  }

  private buildGridPosition(): string {
    const view = this.surface.view();
    return `${view.x}px ${view.y}px, ${view.x}px ${view.y}px`;
  }

  private buildZoomLabel(): string {
    return `${Math.round(this.surface.view().scale * 100)}%`;
  }

  private buildLinks(): LinkView[] {
    const graph = this.surface.graph();
    if (!graph) {
      return [];
    }
    const nodes = new Map(this.surface.nodes().map((node) => [node.id, node]));
    const views: LinkView[] = [];
    for (const link of this.surface.links()) {
      const source = nodes.get(link.from.node);
      const target = nodes.get(link.to.node);
      if (source && target) {
        views.push(this.linkView(link, source, target, linkType(graph, link)));
      }
    }
    return views;
  }

  private linkView(
    link: CanvasLink,
    source: CanvasNode,
    target: CanvasNode,
    type: CanvasSocketType,
  ): LinkView {
    const metrics = this.surface.metrics();
    const from = socketPoint(source, metrics[source.id], 'out', link.from.slot);
    const to = socketPoint(target, metrics[target.id], 'in', link.to.slot);
    const path = linkPath(from, to);
    return {
      id: link.id,
      d: path.d,
      mx: path.mx,
      my: path.my,
      type,
      classes: this.linkClasses(type, source, target),
    };
  }

  private linkClasses(type: CanvasSocketType, source: CanvasNode, target: CanvasNode): string {
    const selection = this.surface.selection();
    const classes = ['lk', `t-${type}`];
    if (target.status === 'running') {
      classes.push('is-flow');
    }
    if (!source.enabled || !target.enabled) {
      classes.push('is-dim');
    }
    if (selection.has(source.id) || selection.has(target.id)) {
      classes.push('is-sel');
    }
    return classes.join(' ');
  }

  private buildTempLink(): TempLinkView | null {
    const temp = this.surface.linking();
    const node = temp && this.surface.nodeById(temp.pending.node);
    if (!temp || !node) {
      return null;
    }
    const anchor: Point = socketPoint(
      node,
      this.surface.metrics()[node.id],
      temp.pending.dir,
      temp.pending.slot,
    );
    const path =
      temp.pending.dir === 'out' ? linkPath(anchor, temp.cursor) : linkPath(temp.cursor, anchor);
    return { d: path.d, classes: `lk lk-temp t-${temp.pending.type}` };
  }
}
