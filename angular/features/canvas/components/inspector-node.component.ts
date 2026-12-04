import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Badge } from '@components/badge';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { fieldChecked, fieldValue, setFieldValue } from '@shared/utils/dom';
import { openUrl } from '@tauri-apps/plugin-opener';

import { CANVAS_CATEGORIES } from '../canvas.defs';
import { CanvasNode, CanvasResult, CanvasState, CanvasWidgetDef } from '../canvas.models';
import { CanvasResourceOption } from '../canvas.resources';
import { CanvasResourceService } from '../canvas.resources.service';
import { nodeDef } from '../canvas.rules';
import { CanvasService } from '../canvas.service';
import { inputRows, InspectorBadge, InspectorIoRow, InspectorParam } from './inspector.rules';
import { InspectorResultSource, nodeBadge, outputRows, paramRows } from './inspector.rules';
import { resultSource, selectionGroupRect, SHORTCUTS } from './inspector.rules';
import { CanvasInspectorLegend } from './inspector-legend.component';
import { OutputItem, thumbStyle, versionItems, VersionNav, versionNav } from './outputs.rules';
import { CanvasResourcePicker } from './resource-picker.component';

interface NodeView {
  node: CanvasNode;
  categoryClass: string;
  categoryText: string;
  description: string;
  badge: InspectorBadge;
  inputs: InspectorIoRow[];
  outputs: InspectorIoRow[];
  params: InspectorParam[];
  result: CanvasResult | null;
  source: InspectorResultSource | null;
  versions: OutputItem[];
  nav: VersionNav;
}

interface MemberView {
  node: CanvasNode;
  categoryClass: string;
  badge: InspectorBadge;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-canvas-inspector-node',
  host: { 'data-testid': 'cv-inspector-node', class: 'contents' },
  imports: [NgTemplateOutlet, Badge, Icon, CoreModule, CanvasInspectorLegend, CanvasResourcePicker],
  templateUrl: './inspector-node.component.html',
})
export class CanvasInspectorNode {
  private readonly canvas = inject(CanvasService);
  private readonly language = inject(LanguageService);
  private readonly resources = inject(CanvasResourceService);

  readonly state = input.required<CanvasState>();
  readonly shortcuts = SHORTCUTS;
  readonly thumbStyle = thumbStyle;
  readonly selected = computed(this.buildSelected.bind(this));
  readonly view = computed(this.buildView.bind(this));
  readonly members = computed(this.buildMembers.bind(this));
  readonly enabled = computed(this.buildEnabled.bind(this));

  focusNode(nodeId: string): void {
    this.canvas.requestFocus(this.state().projectId, nodeId);
  }

  changeTitle(nodeId: string, event: Event): void {
    this.canvas.setTitle(this.state().projectId, nodeId, fieldValue(event));
  }

  changeEnabled(event: Event): void {
    this.canvas.setEnabled(this.state().projectId, this.selectedIds(), fieldChecked(event));
  }

  commitText(nodeId: string, widget: CanvasWidgetDef, event: Event): void {
    this.canvas.setValue(this.state().projectId, nodeId, widget.key, fieldValue(event));
  }

  pickResource(nodeId: string, widget: CanvasWidgetDef, option: CanvasResourceOption | null): void {
    this.canvas.setValue(this.state().projectId, nodeId, widget.key, option?.ref ?? '');
  }

  insertPrompt(nodeId: string, widget: CanvasWidgetDef, option: CanvasResourceOption | null): void {
    const text = option ? this.resources.promptText(option.id) : null;
    if (text === null) {
      return;
    }
    const projectId = this.state().projectId;
    const current = String(this.canvas.node(projectId, nodeId)?.values[widget.key] ?? '').trimEnd();
    this.canvas.setValue(projectId, nodeId, widget.key, current ? `${current}\n${text}` : text);
  }

  commitBool(nodeId: string, widget: CanvasWidgetDef, event: Event): void {
    this.canvas.setValue(this.state().projectId, nodeId, widget.key, fieldChecked(event));
  }

  commitNumber(nodeId: string, widget: CanvasWidgetDef, event: Event): void {
    const projectId = this.state().projectId;
    const raw = Number(fieldValue(event));
    if (!Number.isNaN(raw)) {
      this.canvas.setValue(projectId, nodeId, widget.key, raw);
    }
    const value = this.canvas.node(projectId, nodeId)?.values[widget.key] ?? widget.value;
    setFieldValue(event, String(value));
  }

  selectVersion(nodeId: string, no: number | null): void {
    if (no !== null) {
      this.canvas.selectVersion(this.state().projectId, nodeId, no);
    }
  }

  openPreview(nodeId: string, no: number | null): void {
    this.canvas.openPreview(this.state().projectId, nodeId, no ?? undefined);
  }

  deleteVersion(nodeId: string, no: number): void {
    this.canvas.deleteVersion(this.state().projectId, nodeId, no);
  }

  openSource(url: string): void {
    void openUrl(url);
  }

  align(axis: 'x' | 'y'): void {
    this.canvas.align(this.state().projectId, this.selectedIds(), axis);
  }

  addGroup(): void {
    this.canvas.addGroup(this.state().projectId, selectionGroupRect(this.selected()));
  }

  private selectedIds(): string[] {
    return this.selected().map(this.idOf);
  }

  private idOf(node: CanvasNode): string {
    return node.id;
  }

  private text(key: string): string {
    return this.language.translate(key as LanguageKey);
  }

  private buildSelected(): CanvasNode[] {
    const state = this.state();
    return state.graph.nodes.filter((node) => state.selection.includes(node.id));
  }

  private buildView(): NodeView | null {
    const nodes = this.selected();
    if (nodes.length !== 1) {
      return null;
    }
    const node = nodes[0];
    const def = nodeDef(node.type);
    const graph = this.state().graph;
    const category = CANVAS_CATEGORIES.find((entry) => entry.id === def.category);
    const result = node.result ?? this.resources.previewOf(node);
    return {
      node,
      categoryClass: `cat-${def.category}`,
      categoryText: category ? this.text(category.labelKey) : def.category,
      description: this.text(def.descKey),
      badge: nodeBadge(node),
      inputs: inputRows(graph, node, def),
      outputs: outputRows(graph, node, def),
      params: paramRows(node),
      result,
      source: resultSource(result, this.language.locale()),
      versions: versionItems(node),
      nav: versionNav(node),
    };
  }

  private buildMembers(): MemberView[] {
    return this.selected().map(this.buildMember.bind(this));
  }

  private buildMember(node: CanvasNode): MemberView {
    return {
      node,
      categoryClass: `cat-${nodeDef(node.type).category}`,
      badge: nodeBadge(node),
    };
  }

  private buildEnabled(): boolean {
    return this.selected().every(this.isEnabled);
  }

  private isEnabled(node: CanvasNode): boolean {
    return node.enabled;
  }
}
