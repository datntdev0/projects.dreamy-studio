import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject } from '@angular/core';
import { input, signal } from '@angular/core';
import { Icon } from '@components/icon';
import { Resizer } from '@components/resizer';
import { EncoderMedia, EncoderMediaSource, EncoderTimeline } from '@services/models/encoder.models';
import { CoreModule } from '@shared/core.module';
import { fieldValue } from '@shared/utils/dom';

import {
  EncoderBinFilter,
  EncoderBinGroup,
  EncoderMediaDrag,
  EncoderView,
} from '../encoder.models';
import { capturePointer, laneAt } from '../encoder.pointer';
import { BIN_FILTERS, binGroups, isTimed, kindKey, MEDIA_ICONS } from '../encoder.rules';
import { isBinMedia, pxToMs, secondsText, SOURCE_ICONS, usageCount } from '../encoder.rules';
import { EncoderService } from '../encoder.service';

interface MediaPress {
  media: EncoderMedia;
  startX: number;
  startY: number;
}

const DRAG_THRESHOLD = 4;

function isOtherSource(source: EncoderMediaSource, candidate: EncoderMediaSource): boolean {
  return candidate !== source;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-encoder-editor-bin',
  host: { 'data-testid': 'encoder-editor-bin', class: 'enc-bin' },
  imports: [Icon, Resizer, CoreModule],
  templateUrl: './bin.component.html',
})
export class EncoderEditorBin {
  private readonly encoder = inject(EncoderService);
  private readonly moveListener = this.pointerMove.bind(this);
  private readonly upListener = this.pointerUp.bind(this);
  private readonly cancelListener = this.cancelDrag.bind(this);
  private readonly keyListener = this.keyDown.bind(this);
  private press: MediaPress | null = null;

  readonly projectId = input.required<number>();
  readonly width = this.encoder.binWidth;
  readonly limits = this.encoder.binLimits;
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

  setFilter(filter: EncoderBinFilter): void {
    this.encoder.patchView(this.projectId(), { binFilter: filter });
  }

  toggleGroup(group: EncoderBinGroup): void {
    const collapsed = this.view().binCollapsed;
    const next = group.collapsed
      ? collapsed.filter(isOtherSource.bind(null, group.source))
      : [...collapsed, group.source];
    this.encoder.patchView(this.projectId(), { binCollapsed: next });
  }

  setQuery(event: Event): void {
    this.encoder.patchView(this.projectId(), { binQuery: fieldValue(event) });
  }

  append(media: EncoderMedia): void {
    this.encoder.append(this.projectId(), media.id);
  }

  async refresh(): Promise<void> {
    this.refreshing.set(true);
    try {
      await this.encoder.refreshMedia(this.projectId());
    } finally {
      this.refreshing.set(false);
    }
  }

  async importImage(): Promise<void> {
    this.importing.set(true);
    try {
      await this.encoder.importImages(this.projectId());
    } finally {
      this.importing.set(false);
    }
  }

  pressMedia(media: EncoderMedia, event: PointerEvent): void {
    if (event.button !== 0 || media.missing) {
      return;
    }
    capturePointer(event.currentTarget as HTMLElement, event.pointerId);
    this.press = { media, startX: event.clientX, startY: event.clientY };
    this.listen();
  }

  isDragging(media: EncoderMedia): boolean {
    return this.ghost()?.media.id === media.id;
  }

  durationOf(media: EncoderMedia): string {
    return isTimed(media.kind) ? secondsText(media.durationMs) : '';
  }

  usesOf(media: EncoderMedia): number {
    const timeline = this.timeline();
    return timeline ? usageCount(timeline, media.id) : 0;
  }

  thumbOf(media: EncoderMedia): string | null {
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
    this.encoder.moveMediaDrag(drag, pxToMs(hit?.offsetX ?? 0, this.view().pxPerSec));
  }

  private pointerUp(): void {
    this.unlisten();
    if (this.ghost()) {
      this.encoder.endMediaDrag();
    }
  }

  private cancelDrag(): void {
    this.unlisten();
    if (this.ghost()) {
      this.encoder.cancelMediaDrag();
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

  private buildGhost(): EncoderMediaDrag | null {
    const drag = this.encoder.mediaDrag();
    return drag?.projectId === this.projectId() ? drag : null;
  }

  private buildView(): EncoderView {
    return this.encoder.viewOf(this.projectId());
  }

  private buildTimeline(): EncoderTimeline | null {
    return this.encoder.timelineOf(this.projectId());
  }

  private buildGroups(): EncoderBinGroup[] {
    const timeline = this.timeline();
    return timeline ? binGroups(timeline, this.view()) : [];
  }

  private buildTotal(): number {
    return this.timeline()?.media.filter(isBinMedia).length ?? 0;
  }
}
