import { inject, Injectable } from '@angular/core';
import { ProjectLabels } from '@features/project/project.labels';
import { TabsService } from '@layout/tabs.service';
import { ProjectContextService } from '@services/project-context.service';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { CanvasGroup, CanvasPendingLink } from '../canvas.models';
import { firstCompatibleSlot, inputFull, nodeDef } from '../canvas.rules';
import { CanvasService } from '../canvas.service';
import {
  boundsOf,
  groupRect,
  groupRectAround,
  nodeInsideRect,
  Point,
  snapPoint,
} from './canvas.geometry';
import { CanvasSurface } from './canvas.surface';

const EMPTY_GROUP_SIZE = { w: 420, h: 260 };
const DEFAULT_GROUP_ORIGIN: Point = { x: 120, y: 120 };
const NEW_NODE_LIFT = 20;
const LEFT_NODE_GAP = 20;
const NEVER_TAKEN = (): boolean => false;

@Injectable()
export class CanvasActions {
  private readonly service = inject(CanvasService);
  private readonly surface = inject(CanvasSurface);
  private readonly toasts = inject(ToastService);
  private readonly language = inject(LanguageService);
  private readonly projects = inject(ProjectContextService);
  private readonly projectLabels = inject(ProjectLabels);
  private readonly tabs = inject(TabsService);

  back(): void {
    const project = this.projects.projectById(this.surface.projectId());
    if (project) {
      this.projects.selectOnly(project.id);
      this.tabs.openProject(project.id, project.name, this.projectLabels.iconOf(project.template));
    }
  }

  run(): void {
    void this.service.run(this.surface.projectId());
  }

  stop(): void {
    void this.service.stop(this.surface.projectId());
  }

  openPreview(nodeId: string): void {
    this.service.openPreview(this.surface.projectId(), nodeId);
  }

  save(): void {
    void this.service.save(this.surface.projectId(), this.surface.view());
  }

  retry(nodeId: string): void {
    void this.service.retry(this.surface.projectId(), nodeId);
  }

  toggleSnap(): void {
    this.service.setSnap(this.surface.projectId(), !this.surface.snap());
  }

  fit(onlySelection: boolean): void {
    this.surface.fit(onlySelection);
  }

  selectAll(): void {
    this.service.select(
      this.surface.projectId(),
      this.surface.nodes().map((node) => node.id),
    );
  }

  clearSelection(): void {
    this.service.select(this.surface.projectId(), []);
  }

  dismissOverlays(): void {
    this.surface.menu.set(null);
    this.surface.palette.set(null);
  }

  deleteSelection(): void {
    this.deleteNodes(this.surface.selectionIds());
  }

  deleteNodes(ids: string[]): void {
    if (ids.length) {
      this.service.deleteNodes(this.surface.projectId(), ids);
    }
  }

  copySelection(): void {
    const ids = this.surface.selectionIds();
    if (ids.length) {
      this.service.copy(this.surface.projectId(), ids);
    }
  }

  duplicateSelection(): void {
    const ids = this.surface.selectionIds();
    if (ids.length) {
      this.service.duplicate(this.surface.projectId(), ids);
    }
  }

  pasteAt(world: Point): void {
    if (this.service.hasClipboard()) {
      const at = snapPoint(world, this.surface.snap());
      this.service.paste(this.surface.projectId(), at.x, at.y);
    }
  }

  pasteAtPointer(): void {
    this.pasteAt(this.surface.toWorld(this.surface.pointer));
  }

  pasteAtMenu(): void {
    this.pasteAt(this.surface.menu()?.world ?? this.surface.toWorld(this.surface.viewCenter()));
  }

  toggleEnabled(): void {
    const ids = this.surface.selectionIds();
    if (ids.length) {
      this.service.toggleEnabled(this.surface.projectId(), ids);
    }
  }

  toggleCollapseSelection(): void {
    this.collapse(this.surface.selectionIds());
  }

  collapse(ids: string[]): void {
    if (ids.length) {
      this.service.toggleCollapse(this.surface.projectId(), ids);
    }
  }

  groupSelection(): void {
    this.createGroup(this.surface.toWorld(DEFAULT_GROUP_ORIGIN));
  }

  groupAtMenu(): void {
    this.createGroup(this.surface.menu()?.world ?? this.surface.toWorld(DEFAULT_GROUP_ORIGIN));
  }

  renameMenuGroup(): void {
    this.surface.renamingGroup.set(this.surface.menu()?.targetId ?? null);
  }

  fitMenuGroup(): void {
    const group = this.menuGroup();
    const bounds = group && boundsOf(this.surface.rectsOf(this.insideGroup(group.id)));
    if (group && bounds) {
      this.service.updateGroup(this.surface.projectId(), group.id, groupRectAround(bounds), true);
    }
  }

  selectMenuGroup(): void {
    const group = this.menuGroup();
    if (group) {
      this.service.select(this.surface.projectId(), this.insideGroup(group.id));
    }
  }

  removeMenuGroup(): void {
    const group = this.menuGroup();
    if (group) {
      this.service.removeGroup(this.surface.projectId(), group.id);
    }
  }

  insideGroup(groupId: string): string[] {
    const group = this.surface.groupById(groupId);
    if (!group) {
      return [];
    }
    const area = groupRect(group);
    return this.surface
      .nodes()
      .filter((node) => nodeInsideRect(area, this.surface.rectOf(node)))
      .map((node) => node.id);
  }

  openPaletteAtAnchor(anchor: HTMLElement): void {
    if (this.surface.palette()) {
      this.surface.palette.set(null);
      return;
    }
    const viewport = this.surface.viewportRect();
    const box = anchor.getBoundingClientRect();
    const below = { x: box.left - (viewport?.left ?? 0), y: box.bottom - (viewport?.top ?? 0) + 4 };
    this.surface.openPalette(this.surface.viewCenter(), null, below);
  }

  openPaletteAtMenu(): void {
    const menu = this.surface.menu();
    this.surface.openPalette(menu?.local ?? this.surface.viewCenter(), null);
  }

  addFromPalette(type: string): void {
    const request = this.surface.palette();
    if (!request) {
      return;
    }
    this.surface.palette.set(null);
    const def = nodeDef(type);
    const pending = request.pending;
    const x = pending?.dir === 'in' ? request.world.x - def.width - LEFT_NODE_GAP : request.world.x;
    const at = snapPoint({ x, y: request.world.y - NEW_NODE_LIFT }, this.surface.snap());
    const node = this.service.addNode(this.surface.projectId(), type, at.x, at.y);
    if (pending) {
      this.linkToNode(pending, node.id, false);
    }
  }

  linkToSocket(pending: CanvasPendingLink, node: string, slot: number): void {
    const dragged = { node: pending.node, slot: pending.slot };
    const target = { node, slot };
    const [from, to] = pending.dir === 'out' ? [dragged, target] : [target, dragged];
    this.service.connect(this.surface.projectId(), from, to);
  }

  linkToNode(pending: CanvasPendingLink, nodeId: string, announce: boolean): void {
    const graph = this.surface.graph();
    const node = this.surface.nodeById(nodeId);
    if (!graph || !node) {
      return;
    }
    const def = nodeDef(node.type);
    const slots = pending.dir === 'out' ? def.inputs : def.outputs;
    const taken = pending.dir === 'out' ? this.hasInput.bind(this, nodeId) : NEVER_TAKEN;
    const slot = firstCompatibleSlot(slots, pending.type, taken);
    if (slot >= 0) {
      this.linkToSocket(pending, nodeId, slot);
    } else if (announce) {
      this.announceMissingSocket(pending, node.title);
    }
  }

  unlink(linkId: string): void {
    this.service.unlink(this.surface.projectId(), linkId);
  }

  private createGroup(origin: Point): void {
    const bounds = boundsOf(this.surface.rectsOf(this.surface.selectionIds()));
    const snapped = snapPoint(origin, this.surface.snap());
    const rect = bounds ? groupRectAround(bounds) : { ...snapped, ...EMPTY_GROUP_SIZE };
    const group = this.service.addGroup(this.surface.projectId(), rect);
    this.surface.renamingGroup.set(group.id);
  }

  private hasInput(nodeId: string, slot: number): boolean {
    const graph = this.surface.graph();
    return !!graph && inputFull(graph, { node: nodeId, slot });
  }

  private menuGroup(): CanvasGroup | undefined {
    const id = this.surface.menu()?.targetId;
    return id ? this.surface.groupById(id) : undefined;
  }

  private announceMissingSocket(pending: CanvasPendingLink, title: string): void {
    const key = pending.dir === 'out' ? 'canvas.toast.noInputSlot' : 'canvas.toast.noOutputSlot';
    this.toasts.show(this.language.translate(key, { node: title, type: pending.type }), 'danger');
  }
}
