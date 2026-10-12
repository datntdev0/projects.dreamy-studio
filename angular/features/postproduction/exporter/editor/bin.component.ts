import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject } from '@angular/core';
import { input, signal } from '@angular/core';
import { Icon } from '@components/icon';
import { Resizer } from '@components/resizer';
import {
  ExporterMedia,
  ExporterMediaSource,
  ExporterTimeline,
} from '@services/models/exporter.models';
import { CoreModule } from '@shared/core.module';
import { fieldValue } from '@shared/utils/dom';

import {
  ExporterBinFilter,
  ExporterBinGroup,
  ExporterMediaDrag,
  ExporterView,
} from '../exporter.models';
import { capturePointer, laneAt } from '../exporter.pointer';
import { BIN_FILTERS, binGroups, isTimed, kindKey, MEDIA_ICONS } from '../exporter.rules';
import { isBinMedia, pxToMs, secondsText, SOURCE_ICONS, usageCount } from '../exporter.rules';
import { ExporterService } from '../exporter.service';

interface MediaPress {
  media: ExporterMedia;
  startX: number;
  startY: number;
}

const DRAG_THRESHOLD = 4;

function isOtherSource(source: ExporterMediaSource, candidate: ExporterMediaSource): boolean {
  return candidate !== source;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-editor-bin',
  host: { 'data-testid': 'exporter-editor-bin', class: 'exp-bin' },
  imports: [Icon, Resizer, CoreModule],
  templateUrl: './bin.component.html',
})
export class ExporterEditorBin {
  private readonly exporter = inject(ExporterService);
  private readonly moveListener = this.pointerMove.bind(this);
  private readonly upListener = this.pointerUp.bind(this);
  private readonly cancelListener = this.cancelDrag.bind(this);
  private readonly keyListener = this.keyDown.bind(this);
  private press: MediaPress | null = null;

  readonly projectId = input.required<number>();
  readonly width = this.exporter.binWidth;
  readonly limits = this.exporter.binLimits;
  readonly view = computed(this.buildView.bind(this));
  readonly timeline = computed(this.buildTimeline.bind(this));
  readonly groups = computed(this.buildGroups.bind(this));
  readonly total = computed(this.buildTotal.bind(this));
  readonly refreshing = signal(false);
  readonly importing = signal(false);
  readonly filters = BIN_FILTERS;
  readonly kindKey = kindKey;
  readonly mediaIcons = MEDIA_ICONS;
  readonly sourceIcons = SOURCE_ICONS;
  readonly ghost = computed(this.buildGhost.bind(this));

  constructor() {
    inject(DestroyRef).onDestroy(this.cancelDrag.bind(this));
  }

  setFilter(filter: ExporterBinFilter): void {
    this.exporter.patchView(this.projectId(), { binFilter: filter });
  }

  toggleGroup(group: ExporterBinGroup): void {
    const collapsed = this.view().binCollapsed;
    const next = group.collapsed
      ? collapsed.filter(isOtherSource.bind(null, group.source))
      : [...collapsed, group.source];
    this.exporter.patchView(this.projectId(), { binCollapsed: next });
  }

  setQuery(event: Event): void {
    this.exporter.patchView(this.projectId(), { binQuery: fieldValue(event) });
  }

  append(media: ExporterMedia): void {
    this.exporter.append(this.projectId(), media.id);
  }

  async refresh(): Promise<void> {
    this.refreshing.set(true);
    try {
      await this.exporter.refreshMedia(this.projectId());
    } finally {
      this.refreshing.set(false);
    }
  }

  async importImage(): Promise<void> {
    this.importing.set(true);
    try {
      await this.exporter.importImages(this.projectId());
    } finally {
      this.importing.set(false);
    }
  }

  pressMedia(media: ExporterMedia, event: PointerEvent): void {
    if (event.button !== 0 || media.missing) {
      return;
    }
    capturePointer(event.currentTarget as HTMLElement, event.pointerId);
    this.press = { media, startX: event.clientX, startY: event.clientY };
    this.listen();
  }

  isDragging(media: ExporterMedia): boolean {
    return this.ghost()?.media.id === media.id;
  }

  durationOf(media: ExporterMedia): string {
    return isTimed(media.kind) ? secondsText(media.durationMs) : '';
  }

  usesOf(media: ExporterMedia): number {
    const timeline = this.timeline();
    return timeline ? usageCount(timeline, media.id) : 0;
  }

  thumbOf(media: ExporterMedia): string | null {
    const source = media.thumb ?? (media.kind === 'image' ? media.url : null);
    return source ? `url("${source}")` : null;
  }

  private pointerMove(event: PointerEvent): void {
    const press = this.press;
    if (!press || (!this.ghost() && !this.beyondThreshold(press, event))) {
      return;
    }
    const hit = laneAt(event.clientX, event.clientY);
    const drag = {
      projectId: this.projectId(),
      media: press.media,
      clientX: event.clientX,
      clientY: event.clientY,
      trackId: hit?.trackId ?? null,
    };
    this.exporter.moveMediaDrag(drag, pxToMs(hit?.offsetX ?? 0, this.view().pxPerSec));
  }

  private pointerUp(): void {
    this.unlisten();
    if (this.ghost()) {
      this.exporter.endMediaDrag();
    }
  }

  private cancelDrag(): void {
    this.unlisten();
    if (this.ghost()) {
      this.exporter.cancelMediaDrag();
    }
  }

  private keyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && this.press) {
      event.preventDefault();
      event.stopPropagation();
      this.cancelDrag();
    }
  }

  private beyondThreshold(press: MediaPress, event: PointerEvent): boolean {
    return Math.hypot(event.clientX - press.startX, event.clientY - press.startY) >= DRAG_THRESHOLD;
  }

  private listen(): void {
    window.addEventListener('pointermove', this.moveListener);
    window.addEventListener('pointerup', this.upListener);
    window.addEventListener('pointercancel', this.cancelListener);
    window.addEventListener('keydown', this.keyListener, true);
  }

  private unlisten(): void {
    this.press = null;
    window.removeEventListener('pointermove', this.moveListener);
    window.removeEventListener('pointerup', this.upListener);
    window.removeEventListener('pointercancel', this.cancelListener);
    window.removeEventListener('keydown', this.keyListener, true);
  }

  private buildGhost(): ExporterMediaDrag | null {
    const drag = this.exporter.mediaDrag();
    return drag?.projectId === this.projectId() ? drag : null;
  }

  private buildView(): ExporterView {
    return this.exporter.viewOf(this.projectId());
  }

  private buildTimeline(): ExporterTimeline | null {
    return this.exporter.timelineOf(this.projectId());
  }

  private buildGroups(): ExporterBinGroup[] {
    const timeline = this.timeline();
    return timeline ? binGroups(timeline, this.view()) : [];
  }

  private buildTotal(): number {
    return this.timeline()?.media.filter(isBinMedia).length ?? 0;
  }
}
