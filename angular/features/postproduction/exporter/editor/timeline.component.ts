import { ChangeDetectionStrategy, Component, computed, effect, ElementRef } from '@angular/core';
import { afterNextRender, DestroyRef, inject, signal } from '@angular/core';
import { input, untracked, viewChild } from '@angular/core';
import { Icon } from '@components/icon';
import { Resizer } from '@components/resizer';
import { Slider } from '@components/slider';
import { ExporterTimeline, ExporterTrackKind } from '@services/models/exporter.models';
import { CoreModule } from '@shared/core.module';

import { canAddTrack } from '../exporter.edit';
import {
  ExporterRulerTick,
  ExporterTool,
  ExporterTrackRow,
  ExporterView,
} from '../exporter.models';
import { ExporterViewport } from '../exporter.models';
import { canvasWidth, msToPx, pxToMs, rulerTicks, timecode } from '../exporter.rules';
import { timelineDuration } from '../exporter.rules';
import { sliderToZoom, trackRows, ZOOM_SLIDER_MAX, zoomToSlider } from '../exporter.rules';
import { ExporterService } from '../exporter.service';
import { ExporterEditorTrack } from './track.component';

interface MarkRange {
  left: number;
  width: number;
}

interface ScrollExtent {
  width: number;
  height: number;
}

const FOLLOW_MARGIN = 48;
const FIT_PADDING = 64;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-editor-timeline',
  host: { 'data-testid': 'exporter-editor-timeline', class: 'exp-tl' },
  imports: [Icon, Resizer, Slider, CoreModule, ExporterEditorTrack],
  templateUrl: './timeline.component.html',
})
export class ExporterEditorTimeline {
  private readonly exporter = inject(ExporterService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private readonly canvas = viewChild<ElementRef<HTMLElement>>('canvas');
  private readonly hbar = viewChild<ElementRef<HTMLElement>>('hbar');
  private readonly vbar = viewChild<ElementRef<HTMLElement>>('vbar');

  readonly projectId = input.required<number>();
  readonly height = this.exporter.timelineHeight;
  readonly limits = this.exporter.timelineLimits;
  readonly view = computed(this.buildView.bind(this));
  readonly timeline = computed(this.buildTimeline.bind(this));
  readonly rows = computed(this.buildRows.bind(this));
  readonly width = computed(this.buildWidth.bind(this));
  readonly ticks = computed(this.buildTicks.bind(this));
  readonly playheadPx = computed(this.buildPlayheadPx.bind(this));
  readonly marks = computed(this.buildMarks.bind(this));
  readonly current = computed(this.buildCurrent.bind(this));
  readonly hasSelection = computed(this.buildHasSelection.bind(this));
  readonly canAddVideo = computed(this.buildCanAddVideo.bind(this));
  readonly canAddAudio = computed(this.buildCanAddAudio.bind(this));
  readonly canUndo = computed(this.buildCanUndo.bind(this));
  readonly canRedo = computed(this.buildCanRedo.bind(this));
  readonly viewport = signal<ExporterViewport>({ left: 0, right: 0 });
  readonly playheadHidden = computed(this.buildPlayheadHidden.bind(this));
  readonly extent = signal<ScrollExtent>({ width: 0, height: 0 });
  readonly zoomMax = ZOOM_SLIDER_MAX;
  readonly zoomPosition = computed(this.buildZoomPosition.bind(this));
  private seeking = false;
  private mirroredLeft = 0;
  private mirroredTop = 0;

  constructor() {
    effect(this.followPlayhead.bind(this));
    effect(this.prepareWaveforms.bind(this));
    afterNextRender(this.observeViewport.bind(this));
  }

  syncViewport(): void {
    const element = this.scroller()?.nativeElement;
    if (element) {
      this.publishViewport(element);
      this.publishExtent(element);
      this.mirrorBars(element);
    }
  }

  scrollFromBar(): void {
    const element = this.scroller()?.nativeElement;
    const hbar = this.hbar()?.nativeElement;
    const vbar = this.vbar()?.nativeElement;
    if (!element || !hbar || !vbar) {
      return;
    }
    if (hbar.scrollLeft !== this.mirroredLeft) {
      element.scrollLeft = hbar.scrollLeft;
    }
    if (vbar.scrollTop !== this.mirroredTop) {
      element.scrollTop = vbar.scrollTop;
    }
  }

  undo(): void {
    this.exporter.undo(this.projectId());
  }

  redo(): void {
    this.exporter.redo(this.projectId());
  }

  setTool(tool: ExporterTool): void {
    this.exporter.patchView(this.projectId(), { tool });
  }

  toggleSnapping(): void {
    this.exporter.patchView(this.projectId(), { snapping: !this.view().snapping });
  }

  split(): void {
    this.exporter.splitAtPlayhead(this.projectId());
  }

  remove(ripple: boolean): void {
    this.exporter.deleteSelected(this.projectId(), ripple);
  }

  addTrack(kind: ExporterTrackKind): void {
    this.exporter.addTrack(this.projectId(), kind);
  }

  zoom(direction: 1 | -1): void {
    this.exporter.zoomBy(this.projectId(), direction);
  }

  setZoom(position: number): void {
    this.exporter.setZoom(this.projectId(), sliderToZoom(position));
  }

  fit(): void {
    const timeline = this.timeline();
    const element = this.scroller()?.nativeElement;
    if (!timeline || !element) {
      return;
    }
    const seconds = Math.max(1, timelineDuration(timeline) / 1000);
    const lanes = element.clientWidth - this.headWidth(element) - FIT_PADDING;
    this.exporter.setZoom(this.projectId(), lanes / seconds);
    element.scrollLeft = 0;
  }

  rulerDown(event: PointerEvent): void {
    const ruler = event.currentTarget as HTMLElement;
    ruler.setPointerCapture(event.pointerId);
    this.seeking = true;
    this.exporter.pause(this.projectId());
    this.seekTo(ruler, event.clientX);
  }

  rulerMove(event: PointerEvent): void {
    if (this.seeking) {
      this.seekTo(event.currentTarget as HTMLElement, event.clientX);
    }
  }

  rulerUp(): void {
    this.seeking = false;
  }

  onWheel(event: WheelEvent): void {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      this.zoom(event.deltaY < 0 ? 1 : -1);
    }
  }

  private seekTo(ruler: HTMLElement, clientX: number): void {
    const rect = ruler.getBoundingClientRect();
    this.exporter.seek(this.projectId(), pxToMs(clientX - rect.left, this.view().pxPerSec));
  }

  private observeViewport(): void {
    const element = this.scroller()?.nativeElement;
    if (!element) {
      return;
    }
    const observer = new ResizeObserver(this.syncViewport.bind(this));
    observer.observe(element);
    const canvas = this.canvas()?.nativeElement;
    if (canvas) {
      observer.observe(canvas);
    }
    this.destroyRef.onDestroy(observer.disconnect.bind(observer));
    this.syncViewport();
  }

  private publishExtent(element: HTMLElement): void {
    const width = Math.max(0, element.scrollWidth - this.headWidth(element));
    const height = Math.max(0, element.scrollHeight - this.cssLength(element, '--exp-ruler'));
    const current = this.extent();
    if (current.width !== width || current.height !== height) {
      this.extent.set({ width, height });
    }
  }

  private mirrorBars(element: HTMLElement): void {
    const hbar = this.hbar()?.nativeElement;
    const vbar = this.vbar()?.nativeElement;
    if (hbar) {
      hbar.scrollLeft = element.scrollLeft;
      this.mirroredLeft = hbar.scrollLeft;
    }
    if (vbar) {
      vbar.scrollTop = element.scrollTop;
      this.mirroredTop = vbar.scrollTop;
    }
  }

  private publishViewport(element: HTMLElement): void {
    const left = element.scrollLeft;
    const right = left + Math.max(0, element.clientWidth - this.headWidth(element));
    const current = this.viewport();
    if (current.left !== left || current.right !== right) {
      this.viewport.set({ left, right });
    }
  }

  private headWidth(element: HTMLElement): number {
    return this.cssLength(element, '--exp-head');
  }

  private cssLength(element: HTMLElement, property: string): number {
    const value = getComputedStyle(element).getPropertyValue(property);
    return Number.parseFloat(value) || 0;
  }

  private prepareWaveforms(): void {
    const timeline = this.timeline();
    untracked(this.exporter.prepareWaveforms.bind(this.exporter, this.projectId(), timeline));
  }

  private followPlayhead(): void {
    const view = this.view();
    const element = this.scroller()?.nativeElement;
    if (!view.playing || !element) {
      return;
    }
    const x = msToPx(view.playheadMs, view.pxPerSec);
    untracked(this.scrollInto.bind(this, element, x));
  }

  private scrollInto(element: HTMLElement, x: number): void {
    const visible = element.clientWidth - this.headWidth(element);
    if (x < element.scrollLeft || x > element.scrollLeft + visible - FOLLOW_MARGIN) {
      element.scrollLeft = Math.max(0, x - FOLLOW_MARGIN);
    }
  }

  private buildView(): ExporterView {
    return this.exporter.viewOf(this.projectId());
  }

  private buildZoomPosition(): number {
    return zoomToSlider(this.view().pxPerSec);
  }

  private buildTimeline(): ExporterTimeline | null {
    return this.exporter.timelineOf(this.projectId());
  }

  private buildRows(): ExporterTrackRow[] {
    const timeline = this.timeline();
    return timeline ? trackRows(timeline, this.view()) : [];
  }

  private buildWidth(): number {
    const timeline = this.timeline();
    return canvasWidth(timeline ? timelineDuration(timeline) : 0, this.view().pxPerSec);
  }

  private buildTicks(): ExporterRulerTick[] {
    return rulerTicks(this.width(), this.view().pxPerSec);
  }

  private buildPlayheadHidden(): boolean {
    return this.playheadPx() < this.viewport().left;
  }

  private buildPlayheadPx(): number {
    const view = this.view();
    return msToPx(view.playheadMs, view.pxPerSec);
  }

  private buildMarks(): MarkRange | null {
    const view = this.view();
    if (view.markInMs === null && view.markOutMs === null) {
      return null;
    }
    const timeline = this.timeline();
    const from = view.markInMs ?? 0;
    const to = view.markOutMs ?? (timeline ? timelineDuration(timeline) : from);
    return { left: msToPx(from, view.pxPerSec), width: msToPx(to - from, view.pxPerSec) };
  }

  private buildCurrent(): string {
    return timecode(this.view().playheadMs, this.timeline()?.sequence.fps ?? 24);
  }

  private buildCanAddVideo(): boolean {
    const timeline = this.timeline();
    return !!timeline && canAddTrack(timeline, 'video');
  }

  private buildCanAddAudio(): boolean {
    const timeline = this.timeline();
    return !!timeline && canAddTrack(timeline, 'audio');
  }

  private buildCanUndo(): boolean {
    return this.exporter.canUndo(this.projectId());
  }

  private buildCanRedo(): boolean {
    return this.exporter.canRedo(this.projectId());
  }

  private buildHasSelection(): boolean {
    return this.view().selectedClipId !== null;
  }
}
