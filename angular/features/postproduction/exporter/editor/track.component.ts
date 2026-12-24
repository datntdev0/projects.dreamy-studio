import { afterRenderEffect, ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { DestroyRef, ElementRef, HostListener, inject, input, signal } from '@angular/core';
import { viewChild } from '@angular/core';
import { Icon } from '@components/icon';
import { ExporterTrackKind, ExporterWaveform } from '@services/models/exporter.models';
import { CoreModule } from '@shared/core.module';

import { canAddTrack } from '../exporter.edit';
import { ExporterAddTrackOption } from '../exporter.models';
import { ExporterClipBox, ExporterClipDrag, ExporterClipEdge } from '../exporter.models';
import { ExporterTrackRow, ExporterView, ExporterViewport } from '../exporter.models';
import { ExporterSpan, ExporterTool } from '../exporter.models';
import { capturePointer, laneAt } from '../exporter.pointer';
import { ADD_TRACK_OPTIONS, MEDIA_ICONS, msToPx, pxToMs } from '../exporter.rules';
import { secondsText, TRACK_NAME_MAX } from '../exporter.rules';
import { ExporterService } from '../exporter.service';
import { ExporterEditorWave } from './wave.component';

interface ActiveDrag {
  drag: ExporterClipDrag;
  startX: number;
}

interface AddTrackItem extends ExporterAddTrackOption {
  enabled: boolean;
}

interface MenuPosition {
  left: number;
  top: number;
}

const MENU_WIDTH = 200;
const MENU_HEIGHT = 196;
const MENU_GAP = 2;
const VIEWPORT_MARGIN = 8;

function edgeFor(tool: ExporterTool, edge: ExporterClipEdge): ExporterClipEdge {
  if (tool !== 'stretch') {
    return edge;
  }
  if (edge === 'start') {
    return 'stretch-start';
  }
  return edge === 'end' ? 'stretch-end' : edge;
}

function menuPosition(left: number, above: number, below: number): MenuPosition {
  const fits = below + MENU_HEIGHT <= window.innerHeight - VIEWPORT_MARGIN;
  const right = window.innerWidth - MENU_WIDTH - VIEWPORT_MARGIN;
  return {
    left: Math.max(VIEWPORT_MARGIN, Math.min(left, right)),
    top: Math.max(VIEWPORT_MARGIN, fits ? below : above - MENU_HEIGHT),
  };
}

function anchorPosition(anchor: HTMLElement): MenuPosition {
  const rect = anchor.getBoundingClientRect();
  return menuPosition(rect.left, rect.top - MENU_GAP, rect.bottom + MENU_GAP);
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-editor-track',
  host: { 'data-testid': 'exporter-editor-track', class: 'exp-tl-row' },
  imports: [Icon, CoreModule, ExporterEditorWave],
  templateUrl: './track.component.html',
})
export class ExporterEditorTrack {
  private readonly exporter = inject(ExporterService);
  private readonly menuBox = viewChild<ElementRef<HTMLElement>>('menuBox');
  private readonly menuButton = viewChild<ElementRef<HTMLElement>>('menuButton');
  private readonly renameBox = viewChild<ElementRef<HTMLInputElement>>('renameBox');
  private readonly moveListener = this.clipMove.bind(this);
  private readonly upListener = this.clipUp.bind(this);

  readonly projectId = input.required<number>();
  readonly row = input.required<ExporterTrackRow>();
  readonly viewport = input.required<ExporterViewport>();
  readonly view = computed(this.buildView.bind(this));
  readonly waveforms = computed(this.buildWaveforms.bind(this));
  readonly addOptions = computed(this.buildAddOptions.bind(this));
  readonly dropTarget = computed(this.buildDropTarget.bind(this));
  readonly dropBox = computed(this.buildDropBox.bind(this));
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
    this.menu.set(this.menu() ? null : anchorPosition(event.currentTarget as HTMLElement));
  }

  openMenu(event: MouseEvent): void {
    event.preventDefault();
    this.menu.set(menuPosition(event.clientX, event.clientY, event.clientY));
  }

  addTrack(kind: ExporterTrackKind): void {
    this.menu.set(null);
    this.exporter.addTrack(this.projectId(), kind);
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
    this.exporter.renameTrack(this.projectId(), this.row().track.id, name);
  }

  cancelRename(): void {
    this.renaming.set(false);
  }

  move(direction: -1 | 1): void {
    this.menu.set(null);
    this.exporter.moveTrack(this.projectId(), this.row().track.id, direction);
  }

  remove(): void {
    this.menu.set(null);
    void this.exporter.removeTrack(this.projectId(), this.row().track.id);
  }

  toggle(flag: 'muted' | 'hidden'): void {
    const track = this.row().track;
    this.exporter.updateTrack(this.projectId(), track.id, { [flag]: !track[flag] });
  }

  laneDown(event: PointerEvent): void {
    if (event.target === event.currentTarget) {
      this.exporter.select(this.projectId(), null);
    }
  }

  clipDown(box: ExporterClipBox, edge: ExporterClipEdge, event: PointerEvent): void {
    event.stopPropagation();
    if (event.button !== 0) {
      return;
    }
    if (this.view().tool === 'razor') {
      this.razor(box, event);
      return;
    }
    const drag = this.exporter.beginDrag(
      this.projectId(),
      box.clip.id,
      edgeFor(this.view().tool, edge),
    );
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
    const target = moving ? (laneAt(event.clientX, event.clientY)?.trackId ?? null) : null;
    this.exporter.applyDrag(this.projectId(), this.active.drag, delta, target);
  }

  private clipUp(): void {
    window.removeEventListener('pointermove', this.moveListener);
    window.removeEventListener('pointerup', this.upListener);
    window.removeEventListener('pointercancel', this.upListener);
    if (this.active) {
      this.active = null;
      this.exporter.endDrag(this.projectId());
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

  private razor(box: ExporterClipBox, event: PointerEvent): void {
    const lane = (event.currentTarget as HTMLElement).closest('.exp-lane') as HTMLElement;
    const x = event.clientX - lane.getBoundingClientRect().left;
    this.exporter.splitAt(this.projectId(), box.clip.id, pxToMs(x, this.view().pxPerSec));
  }

  private buildAddOptions(): AddTrackItem[] {
    return ADD_TRACK_OPTIONS.map(this.addItemOf.bind(this));
  }

  private addItemOf(option: ExporterAddTrackOption): AddTrackItem {
    const timeline = this.exporter.timelineOf(this.projectId());
    return { ...option, enabled: !!timeline && canAddTrack(timeline, option.kind) };
  }

  private buildDropTarget(): boolean {
    const drag = this.exporter.mediaDrag();
    return drag?.projectId === this.projectId() && drag.trackId === this.row().track.id;
  }

  private buildDropBox(): ExporterSpan | null {
    const slot = this.dropTarget() ? this.exporter.mediaDrag()?.slot : null;
    if (!slot) {
      return null;
    }
    const pxPerSec = this.view().pxPerSec;
    return { offset: msToPx(slot.startMs, pxPerSec), width: msToPx(slot.durationMs, pxPerSec) };
  }

  private buildView(): ExporterView {
    return this.exporter.viewOf(this.projectId());
  }

  private buildWaveforms(): Record<string, ExporterWaveform> {
    const waveforms: Record<string, ExporterWaveform> = {};
    for (const box of this.row().boxes) {
      const waveform = this.exporter.waveformOf(this.projectId(), box.media.id);
      if (waveform && waveform.peaks.length > 0) {
        waveforms[box.media.id] = waveform;
      }
    }
    return waveforms;
  }
}
