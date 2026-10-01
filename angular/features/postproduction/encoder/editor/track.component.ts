import { afterRenderEffect, ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { DestroyRef, ElementRef, HostListener, inject, input, signal } from '@angular/core';
import { viewChild } from '@angular/core';
import { Icon } from '@components/icon';
import { EncoderWaveform } from '@services/models/encoder.models';
import { CoreModule } from '@shared/core.module';

import { EncoderClipBox, EncoderClipDrag, EncoderClipEdge } from '../encoder.models';
import { EncoderTrackRow, EncoderView, EncoderViewport } from '../encoder.models';
import { MEDIA_ICONS, MEDIA_MIME, pxToMs, secondsText, TRACK_NAME_MAX } from '../encoder.rules';
import { EncoderService } from '../encoder.service';
import { EncoderEditorWave } from './wave.component';

function capturePointer(element: HTMLElement, pointerId: number): void {
  try {
    element.setPointerCapture(pointerId);
  } catch {
    return;
  }
}

interface ActiveDrag {
  drag: EncoderClipDrag;
  startX: number;
}

interface MenuPosition {
  left: number;
  top: number;
}

const MENU_WIDTH = 176;
const MENU_HEIGHT = 148;
const MENU_GAP = 2;
const VIEWPORT_MARGIN = 8;

function laneUnder(clientX: number, clientY: number): string | null {
  const lane = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('.enc-lane');
  return lane?.dataset['trackId'] ?? null;
}

function menuPosition(anchor: HTMLElement): MenuPosition {
  const rect = anchor.getBoundingClientRect();
  const below = rect.bottom + MENU_GAP;
  const fits = below + MENU_HEIGHT <= window.innerHeight - VIEWPORT_MARGIN;
  return {
    left: Math.max(
      VIEWPORT_MARGIN,
      Math.min(rect.left, window.innerWidth - MENU_WIDTH - VIEWPORT_MARGIN),
    ),
    top: fits ? below : rect.top - MENU_HEIGHT - MENU_GAP,
  };
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-encoder-editor-track',
  host: { 'data-testid': 'encoder-editor-track', class: 'enc-tl-row' },
  imports: [Icon, CoreModule, EncoderEditorWave],
  templateUrl: './track.component.html',
})
export class EncoderEditorTrack {
  private readonly encoder = inject(EncoderService);
  private readonly menuBox = viewChild<ElementRef<HTMLElement>>('menuBox');
  private readonly menuButton = viewChild<ElementRef<HTMLElement>>('menuButton');
  private readonly renameBox = viewChild<ElementRef<HTMLInputElement>>('renameBox');
  private readonly moveListener = this.clipMove.bind(this);
  private readonly upListener = this.clipUp.bind(this);

  readonly projectId = input.required<number>();
  readonly row = input.required<EncoderTrackRow>();
  readonly viewport = input.required<EncoderViewport>();
  readonly view = computed(this.buildView.bind(this));
  readonly waveforms = computed(this.buildWaveforms.bind(this));
  readonly dropping = signal(false);
  readonly menu = signal<MenuPosition | null>(null);
  readonly renaming = signal(false);
  readonly nameMax = TRACK_NAME_MAX;
  readonly mediaIcons = MEDIA_ICONS;
  readonly secondsText = secondsText;
  private active: ActiveDrag | null = null;

  constructor() {
    afterRenderEffect(this.focusRename.bind(this));
    inject(DestroyRef).onDestroy(this.clipUp.bind(this));
  }

  @HostListener('document:pointerdown', ['$event'])
  closeMenuOnOutside(event: Event): void {
    const target = event.target;
    const inside = target instanceof Node && this.isInsideMenu(target);
    if (this.menu() && !inside) {
      this.menu.set(null);
    }
  }

  @HostListener('document:keydown.escape')
  closeMenuOnEscape(): void {
    this.menu.set(null);
  }

  toggleMenu(event: Event): void {
    this.menu.set(this.menu() ? null : menuPosition(event.currentTarget as HTMLElement));
  }

  startRename(): void {
    this.menu.set(null);
    this.renaming.set(true);
  }

  commitRename(event: Event): void {
    if (!this.renaming()) {
      return;
    }
    this.renaming.set(false);
    const name = (event.target as HTMLInputElement).value;
    this.encoder.renameTrack(this.projectId(), this.row().track.id, name);
  }

  cancelRename(): void {
    this.renaming.set(false);
  }

  move(direction: -1 | 1): void {
    this.menu.set(null);
    this.encoder.moveTrack(this.projectId(), this.row().track.id, direction);
  }

  remove(): void {
    this.menu.set(null);
    void this.encoder.removeTrack(this.projectId(), this.row().track.id);
  }

  toggle(flag: 'muted' | 'locked' | 'hidden'): void {
    const track = this.row().track;
    this.encoder.updateTrack(this.projectId(), track.id, { [flag]: !track[flag] });
  }

  laneDown(event: PointerEvent): void {
    if (event.target === event.currentTarget) {
      this.encoder.select(this.projectId(), null);
    }
  }

  clipDown(box: EncoderClipBox, edge: EncoderClipEdge, event: PointerEvent): void {
    event.stopPropagation();
    if (event.button !== 0) {
      return;
    }
    if (this.view().tool === 'razor') {
      this.razor(box, event);
      return;
    }
    const drag = this.encoder.beginDrag(this.projectId(), box.clip.id, edge);
    if (drag) {
      capturePointer(event.currentTarget as HTMLElement, event.pointerId);
      this.active = { drag, startX: event.clientX };
      this.listen();
    }
  }

  private clipMove(event: PointerEvent): void {
    if (!this.active) {
      return;
    }
    const delta = pxToMs(event.clientX - this.active.startX, this.view().pxPerSec);
    const moving = this.active.drag.edge === 'move';
    const target = moving ? laneUnder(event.clientX, event.clientY) : null;
    this.encoder.applyDrag(this.projectId(), this.active.drag, delta, target);
  }

  private clipUp(): void {
    window.removeEventListener('pointermove', this.moveListener);
    window.removeEventListener('pointerup', this.upListener);
    window.removeEventListener('pointercancel', this.upListener);
    if (this.active) {
      this.active = null;
      this.encoder.endDrag(this.projectId());
    }
  }

  private listen(): void {
    window.addEventListener('pointermove', this.moveListener);
    window.addEventListener('pointerup', this.upListener);
    window.addEventListener('pointercancel', this.upListener);
  }

  private isInsideMenu(target: Node): boolean {
    const box = this.menuBox()?.nativeElement;
    const button = this.menuButton()?.nativeElement;
    return (box?.contains(target) ?? false) || (button?.contains(target) ?? false);
  }

  private focusRename(): void {
    const input = this.renameBox()?.nativeElement;
    input?.focus();
    input?.select();
  }

  dragOver(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes(MEDIA_MIME) || this.row().track.locked) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    this.dropping.set(true);
  }

  dragLeave(): void {
    this.dropping.set(false);
  }

  drop(event: DragEvent): void {
    this.dropping.set(false);
    const mediaId = event.dataTransfer?.getData(MEDIA_MIME);
    const lane = event.currentTarget as HTMLElement;
    if (!mediaId || !this.encoder.canDrop(this.projectId(), mediaId, this.row().track.id)) {
      return;
    }
    event.preventDefault();
    const x = event.clientX - lane.getBoundingClientRect().left;
    this.encoder.drop(
      this.projectId(),
      mediaId,
      this.row().track.id,
      pxToMs(x, this.view().pxPerSec),
    );
  }

  private razor(box: EncoderClipBox, event: PointerEvent): void {
    const lane = (event.currentTarget as HTMLElement).closest('.enc-lane') as HTMLElement;
    const x = event.clientX - lane.getBoundingClientRect().left;
    this.encoder.splitAt(this.projectId(), box.clip.id, pxToMs(x, this.view().pxPerSec));
  }

  private buildView(): EncoderView {
    return this.encoder.viewOf(this.projectId());
  }

  private buildWaveforms(): Record<string, EncoderWaveform> {
    const waveforms: Record<string, EncoderWaveform> = {};
    for (const box of this.row().boxes) {
      const waveform = this.encoder.waveformOf(this.projectId(), box.media.id);
      if (waveform && waveform.peaks.length > 0) {
        waveforms[box.media.id] = waveform;
      }
    }
    return waveforms;
  }
}
