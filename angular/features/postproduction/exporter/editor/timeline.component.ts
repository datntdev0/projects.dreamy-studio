import { ChangeDetectionStrategy, Component, computed, effect, ElementRef } from '@angular/core';
import { afterNextRender, afterRenderEffect, DestroyRef, inject, signal } from '@angular/core';
import { input, untracked, viewChild } from '@angular/core';
import { Icon } from '@components/icon';
import { Resizer } from '@components/resizer';
import { ExporterTimeline, ExporterTrackKind } from '@services/models/exporter.models';
import { CoreModule } from '@shared/core.module';

import { ExporterZoomScrollbar } from '../_components/zoom-scrollbar.component';
import {
  ExporterRulerTick,
  ExporterTool,
  ExporterTrackRow,
  ExporterView,
} from '../exporter.models';
import { ExporterViewport, ExporterZoomRange, ExporterZoomResize } from '../exporter.models';
import { ADD_TRACK_OPTIONS, canvasWidth, msToPx, pxToMs, rulerTicks } from '../exporter.rules';
import { timecode, timelineDuration, TOOL_OPTIONS } from '../exporter.rules';
import { TRACK_HEIGHT_LIMITS, trackRows, zoomRange } from '../exporter.rules';
import { ExporterService } from '../exporter.service';
import { ExporterEditorTrack } from './track.component';

interface MarkRange {
  left: number;
  width: number;
}

interface LaneMetrics {
  top: number;
  width: number;
  height: number;
}

interface TimeAnchor {
  ms: number;
  px: number;
}

interface TrackAnchor {
  ratio: number;
  px: number;
}

interface HeldScale {
  pxPerSec: number;
  trackHeight: number;
  time: ExporterZoomRange;
  tracks: ExporterZoomRange;
}

const FOLLOW_MARGIN = 48;
const FIT_PADDING = 64;
const WHEEL_ZOOM_RATE = 0.002;

function spanOf(range: ExporterZoomRange): number {
  return range.end - range.start;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-editor-timeline',
  host: { 'data-testid': 'exporter-editor-timeline', class: 'exp-tl' },
  imports: [Icon, Resizer, CoreModule, ExporterEditorTrack, ExporterZoomScrollbar],
  templateUrl: './timeline.component.html',
})
export class ExporterEditorTimeline {
  private readonly exporter = inject(ExporterService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private readonly canvas = viewChild<ElementRef<HTMLElement>>('canvas');

  readonly projectId = input.required<number>();
  readonly height = this.exporter.timelineHeight;
  readonly limits = this.exporter.timelineLimits;
  readonly view = computed(this.buildView.bind(this));
  readonly timeline = computed(this.buildTimeline.bind(this));
  readonly metrics = signal<LaneMetrics>({ top: 0, width: 0, height: 0 });
  readonly rows = computed(this.buildRows.bind(this));
  readonly contentWidth = computed(this.buildContentWidth.bind(this));
  readonly width = computed(this.buildWidth.bind(this));
  readonly ticks = computed(this.buildTicks.bind(this));
  readonly playheadPx = computed(this.buildPlayheadPx.bind(this));
  readonly marks = computed(this.buildMarks.bind(this));
  readonly current = computed(this.buildCurrent.bind(this));
  readonly hasSelection = computed(this.buildHasSelection.bind(this));
  readonly canUndo = computed(this.buildCanUndo.bind(this));
  readonly canRedo = computed(this.buildCanRedo.bind(this));
  readonly viewport = signal<ExporterViewport>({ left: 0, right: 0 });
  readonly playheadHidden = computed(this.buildPlayheadHidden.bind(this));
  readonly timeRange = computed(this.buildTimeRange.bind(this));
  readonly trackRange = computed(this.buildTrackRange.bind(this));
  readonly addOptions = ADD_TRACK_OPTIONS;
  readonly tools = TOOL_OPTIONS;
  private seeking = false;
  private held: HeldScale | null = null;
  private timeAnchor: TimeAnchor | null = null;
  private trackAnchor: TrackAnchor | null = null;
  private appliedZoom = 0;
  private appliedHeight = 0;

  constructor() {
    effect(this.followPlayhead.bind(this));
    afterRenderEffect(this.keepAnchors.bind(this));
    effect(this.prepareWaveforms.bind(this));
    afterNextRender(this.observeViewport.bind(this));
  }

  syncViewport(): void {
    const element = this.scroller()?.nativeElement;
    if (element) {
      this.publishViewport(element);
      this.publishMetrics(element);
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

  holdScale(): void {
    const { pxPerSec, trackHeight } = this.view();
    const time = this.timeRange();
    this.held = { pxPerSec, trackHeight, time, tracks: this.trackRange() };
  }

  panTime(start: number): void {
    this.scrollTo({ left: start * this.contentWidth() });
  }

  panTracks(start: number): void {
    this.scrollTo({ top: start * this.contentHeight() });
  }

  zoomTime(change: ExporterZoomResize): void {
    if (!this.held) {
      return;
    }
    const totalMs = pxToMs(this.contentWidth(), this.view().pxPerSec);
    const pinned = change.edge === 'end' ? change.range.start : change.range.end;
    const px = change.edge === 'end' ? 0 : this.metrics().width;
    const pxPerSec = (this.held.pxPerSec * spanOf(this.held.time)) / spanOf(change.range);
    this.zoomAround(pxPerSec, { ms: pinned * totalMs, px });
  }

  zoomTracks(change: ExporterZoomResize): void {
    if (!this.held) {
      return;
    }
    const ratio = change.edge === 'end' ? change.range.start : change.range.end;
    const px = change.edge === 'end' ? 0 : this.metrics().height;
    const height = (this.held.trackHeight * spanOf(this.held.tracks)) / spanOf(change.range);
    this.trackAnchor = { ratio, px };
    this.exporter.setTrackHeight(this.projectId(), height);
  }

  resetTrackHeight(): void {
    this.exporter.setTrackHeight(this.projectId(), TRACK_HEIGHT_LIMITS.initial);
  }

  fit(): void {
    const timeline = this.timeline();
    if (timeline) {
      const seconds = Math.max(1, timelineDuration(timeline) / 1000);
      this.zoomAround((this.metrics().width - FIT_PADDING) / seconds, { ms: 0, px: 0 });
    }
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
      const pxPerSec = this.view().pxPerSec;
      const px = this.lanePointOf(event);
      const ms = pxToMs(this.viewport().left + px, pxPerSec);
      this.zoomAround(pxPerSec * Math.exp(-event.deltaY * WHEEL_ZOOM_RATE), { ms, px });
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

  private publishMetrics(element: HTMLElement): void {
    const top = element.scrollTop;
    const width = Math.max(0, element.clientWidth - this.headWidth(element));
    const height = Math.max(0, element.clientHeight - this.cssLength(element, '--exp-ruler'));
    const current = this.metrics();
    if (current.top !== top || current.width !== width || current.height !== height) {
      this.metrics.set({ top, width, height });
    }
  }

  private lanePointOf(event: MouseEvent): number {
    const element = event.currentTarget as HTMLElement;
    const left = element.getBoundingClientRect().left + this.headWidth(element);
    return Math.max(0, event.clientX - left);
  }

  private zoomAround(pxPerSec: number, anchor: TimeAnchor): void {
    this.timeAnchor = anchor;
    this.exporter.setZoom(this.projectId(), pxPerSec);
    if (this.view().pxPerSec === this.appliedZoom) {
      this.applyTimeAnchor(this.appliedZoom);
    }
  }

  private keepAnchors(): void {
    const { pxPerSec, trackHeight } = this.view();
    if (pxPerSec !== this.appliedZoom) {
      untracked(this.applyTimeAnchor.bind(this, pxPerSec));
    }
    if (trackHeight !== this.appliedHeight) {
      untracked(this.applyTrackAnchor.bind(this, trackHeight));
    }
  }

  private applyTimeAnchor(pxPerSec: number): void {
    const anchor = this.timeAnchor ?? this.playheadAnchor();
    this.timeAnchor = null;
    this.appliedZoom = pxPerSec;
    if (anchor) {
      this.scrollTo({ left: msToPx(anchor.ms, pxPerSec) - anchor.px });
    }
  }

  private applyTrackAnchor(trackHeight: number): void {
    const anchor = this.trackAnchor;
    this.trackAnchor = null;
    this.appliedHeight = trackHeight;
    if (anchor) {
      this.scrollTo({ top: anchor.ratio * this.contentHeight() - anchor.px });
    }
  }

  private playheadAnchor(): TimeAnchor | null {
    if (this.appliedZoom === 0) {
      return null;
    }
    const { left, right } = this.viewport();
    const ms = this.view().playheadMs;
    const px = msToPx(ms, this.appliedZoom) - left;
    const middle = (right - left) / 2;
    return px >= 0 && px <= right - left
      ? { ms, px }
      : { ms: pxToMs(left + middle, this.appliedZoom), px: middle };
  }

  private scrollTo(position: ScrollToOptions): void {
    this.scroller()?.nativeElement.scrollTo(position);
    this.syncViewport();
  }

  private contentHeight(): number {
    return this.rows().length * this.view().trackHeight;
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

  private buildTimeRange(): ExporterZoomRange {
    return zoomRange(this.viewport().left, this.metrics().width, this.contentWidth());
  }

  private buildTrackRange(): ExporterZoomRange {
    const { top, height } = this.metrics();
    return zoomRange(top, height, this.contentHeight());
  }

  private buildTimeline(): ExporterTimeline | null {
    return this.exporter.timelineOf(this.projectId());
  }

  private buildRows(): ExporterTrackRow[] {
    const timeline = this.timeline();
    return timeline ? trackRows(timeline, this.view()) : [];
  }

  private buildWidth(): number {
    return Math.max(this.contentWidth(), this.metrics().width);
  }

  private buildContentWidth(): number {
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
