import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject } from '@angular/core';
import { input, signal } from '@angular/core';
import { Icon } from '@components/icon';
import { ExporterMedia, ExporterTimeline } from '@services/models/exporter.models';
import { CoreModule } from '@shared/core.module';
import { fieldValue } from '@shared/utils/dom';

import { ExporterBinGroup, ExporterMediaDrag, ExporterMediaScope } from '../exporter.models';
import { capturePointer, laneAt } from '../exporter.pointer';
import { binGroups, isBinMedia, isTimed, MEDIA_ICONS, mediaBackground } from '../exporter.rules';
import { pxToMs, secondsText, usageCounts } from '../exporter.rules';
import { ExporterService } from '../exporter.service';

interface MediaPress {
  media: ExporterMedia;
  startX: number;
  startY: number;
}

const DRAG_THRESHOLD = 4;

function isOtherId(id: string, candidate: string): boolean {
  return candidate !== id;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-editor-bin',
  host: { 'data-testid': 'exporter-editor-bin', class: 'exp-bin' },
  imports: [Icon, CoreModule],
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
  readonly scope = input.required<ExporterMediaScope>();
  readonly collapsed = computed(this.buildCollapsed.bind(this));
  readonly query = computed(this.buildQuery.bind(this));
  readonly timeline = computed(this.buildTimeline.bind(this));
  readonly media = computed(this.buildMedia.bind(this));
  readonly uses = computed(this.buildUses.bind(this));
  readonly groups = computed(this.buildGroups.bind(this));
  readonly total = computed(this.buildTotal.bind(this));
  readonly refreshing = signal(false);
  readonly importing = signal(false);
  readonly mediaIcons = MEDIA_ICONS;
  readonly ghost = computed(this.buildGhost.bind(this));

  constructor() {
    inject(DestroyRef).onDestroy(this.cancelDrag.bind(this));
  }

  toggleGroup(group: ExporterBinGroup): void {
    const collapsed = this.collapsed();
    const next = collapsed.includes(group.id)
      ? collapsed.filter(isOtherId.bind(null, group.id))
      : [...collapsed, group.id];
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

  isUsed(media: ExporterMedia): boolean {
    return this.uses().has(media.id);
  }

  thumbOf(media: ExporterMedia): string | null {
    return mediaBackground(media);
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
    const { pxPerSec } = this.exporter.viewOf(this.projectId());
    this.exporter.moveMediaDrag(drag, pxToMs(hit?.offsetX ?? 0, pxPerSec));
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

  private buildCollapsed(): string[] {
    return this.exporter.viewOf(this.projectId()).binCollapsed;
  }

  private buildMedia(): ExporterMedia[] {
    return this.timeline()?.media ?? [];
  }

  private buildQuery(): string {
    return this.exporter.viewOf(this.projectId()).binQuery;
  }

  private buildTimeline(): ExporterTimeline | null {
    return this.exporter.timelineOf(this.projectId());
  }

  private buildGroups(): ExporterBinGroup[] {
    return binGroups(this.media(), this.scope(), this.query(), this.collapsed());
  }

  private buildTotal(): number {
    return this.media().filter(isBinMedia.bind(null, this.scope())).length;
  }

  private buildUses(): Map<string, number> {
    return usageCounts(this.timeline()?.clips ?? []);
  }
}
