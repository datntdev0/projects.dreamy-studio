import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { CanvasNode, CanvasResult, CanvasSocketType, CanvasWidgetDef } from '../canvas.models';
import { CanvasEngineLabels } from '../canvas.output';
import { CanvasResourceService } from '../canvas.resources.service';
import { compatible, engineLabelsOf, hasTextBody, isRetryable, nodeDef } from '../canvas.rules';
import { slotOptional, visibleWidgets } from '../canvas.rules';
import { CanvasActions } from './canvas.actions';
import { SocketDirection } from './canvas.geometry';
import { DISABLED_TAG, STATUS_TAGS } from './canvas.labels';
import { measureNode } from './canvas.measure';
import { CanvasSurface } from './canvas.surface';

interface ResourceChip {
  key: string;
  label: string | null;
  missing: boolean;
}

interface TagView {
  classes: string;
  key: LanguageKey | null;
  percent: number | null;
}

const PERCENT = 100;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-canvas-node',
  host: { class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './node.component.html',
})
export class CanvasNodeView {
  protected readonly actions = inject(CanvasActions);
  protected readonly surface = inject(CanvasSurface);
  private readonly resources = inject(CanvasResourceService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly root = viewChild.required<ElementRef<HTMLElement>>('root');

  readonly node = input.required<CanvasNode>();
  readonly def = computed(this.buildDef.bind(this));
  readonly retryable = computed(this.buildRetryable.bind(this));
  readonly textBody = computed(this.buildTextBody.bind(this));
  readonly note = computed(this.buildNote.bind(this));
  readonly selected = computed(this.buildSelected.bind(this));
  readonly classes = computed(this.buildClasses.bind(this));
  readonly transform = computed(this.buildTransform.bind(this));
  readonly zIndex = computed(this.buildZIndex.bind(this));
  readonly tag = computed(this.buildTag.bind(this));
  readonly percent = computed(this.buildPercent.bind(this));
  readonly progress = computed(this.buildProgress.bind(this));
  readonly linkedInputs = computed(this.buildLinkedInputs.bind(this));
  readonly linkedOutputs = computed(this.buildLinkedOutputs.bind(this));
  readonly resourceChips = computed(this.buildResourceChips.bind(this));
  readonly result = computed(this.buildResult.bind(this));
  readonly engine = computed(this.buildEngine.bind(this));
  readonly optionalSlots = computed(this.buildOptionalSlots.bind(this));

  constructor() {
    afterNextRender(this.observe.bind(this));
    this.destroyRef.onDestroy(this.release.bind(this));
  }

  openPreview(event: MouseEvent): void {
    event.stopPropagation();
    this.actions.openPreview(this.node().id);
  }

  socketClasses(direction: SocketDirection, slot: number, type: CanvasSocketType): string {
    const linked = direction === 'in' ? this.linkedInputs() : this.linkedOutputs();
    const classes = ['sk', `t-${type}`];
    if (linked.has(slot)) {
      classes.push('is-linked');
    }
    if (direction === 'in' && this.def().inputs[slot]?.limit) {
      classes.push('is-multi');
    }
    if (this.acceptsDrag(direction, type)) {
      classes.push('is-ok');
    }
    if (this.isHot(direction, slot)) {
      classes.push('is-hot');
    }
    return classes.join(' ');
  }

  private acceptsDrag(direction: SocketDirection, type: CanvasSocketType): boolean {
    const pending = this.surface.linking()?.pending;
    return (
      !!pending &&
      pending.dir !== direction &&
      pending.node !== this.node().id &&
      compatible(pending.type, type)
    );
  }

  private isHot(direction: SocketDirection, slot: number): boolean {
    const hot = this.surface.hot();
    return !!hot && hot.node === this.node().id && hot.dir === direction && hot.slot === slot;
  }

  private buildDef(): ReturnType<typeof nodeDef> {
    return nodeDef(this.node().type);
  }

  private buildRetryable(): boolean {
    return isRetryable(this.def());
  }

  private buildTextBody(): boolean {
    return hasTextBody(this.def());
  }

  private buildNote(): string {
    return this.textBody() ? String(this.node().values['text'] ?? '').trim() : '';
  }

  private buildSelected(): boolean {
    return this.surface.selection().has(this.node().id);
  }

  private buildClasses(): string {
    const node = this.node();
    const classes = ['nd', `cat-${this.def().category}`, `st-${node.status}`];
    if (!node.enabled) {
      classes.push('is-off');
    }
    if (this.selected()) {
      classes.push('is-sel');
    }
    if (node.collapsed) {
      classes.push('is-col');
    }
    return classes.join(' ');
  }

  private buildTransform(): string {
    const node = this.node();
    return `translate(${node.x}px,${node.y}px)`;
  }

  private buildZIndex(): number | null {
    return this.surface.front() === this.node().id ? 2 : null;
  }

  private buildTag(): TagView | null {
    const node = this.node();
    const style = node.enabled ? STATUS_TAGS[node.status] : DISABLED_TAG;
    if (style) {
      return { classes: style.classes, key: style.key, percent: null };
    }
    if (node.status === 'running') {
      return { classes: 'nd-tag is-run', key: null, percent: this.percent() };
    }
    return null;
  }

  private buildPercent(): number {
    return Math.round(this.node().progress * PERCENT);
  }

  private buildProgress(): number {
    const node = this.node();
    return node.status === 'running' ? node.progress * PERCENT : 0;
  }

  private buildLinkedInputs(): Map<number, number> {
    const id = this.node().id;
    const counts = new Map<number, number>();
    for (const link of this.surface.links()) {
      if (link.to.node === id) {
        counts.set(link.to.slot, (counts.get(link.to.slot) ?? 0) + 1);
      }
    }
    return counts;
  }

  private buildLinkedOutputs(): Set<number> {
    const id = this.node().id;
    const slots = this.surface.links().filter((link) => link.from.node === id);
    return new Set(slots.map((link) => link.from.slot));
  }

  private buildResult(): CanvasResult | null {
    return this.node().result ?? this.resources.previewOf(this.node());
  }

  private buildEngine(): CanvasEngineLabels | null {
    return engineLabelsOf(this.node());
  }

  private buildOptionalSlots(): boolean[] {
    const node = this.node();
    return this.def().inputs.map((slot) => slotOptional(slot, node));
  }

  private buildResourceChips(): ResourceChip[] {
    const widgets = visibleWidgets(this.node()).filter((widget) => widget.type === 'resource');
    return widgets.map(this.resourceChip.bind(this));
  }

  private resourceChip(widget: CanvasWidgetDef): ResourceChip {
    const value = this.node().values[widget.key];
    const found = this.resources.find(value);
    const loaded = widget.source ? this.resources.loaded(widget.source) : false;
    return { key: widget.key, label: found?.label ?? null, missing: !!value && !found && loaded };
  }

  private observe(): void {
    const element = this.root().nativeElement;
    const observer = new ResizeObserver(this.measure.bind(this));
    observer.observe(element);
    this.destroyRef.onDestroy(observer.disconnect.bind(observer));
    this.measure();
  }

  private measure(): void {
    const metrics = measureNode(this.root().nativeElement);
    this.surface.setMetrics(this.node().id, metrics);
  }

  private release(): void {
    this.surface.dropMetrics(this.node().id);
  }
}
