import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { DestroyRef, effect } from '@angular/core';
import { ElementRef, inject, input, signal, untracked, viewChild } from '@angular/core';
import { viewChildren } from '@angular/core';
import { Icon } from '@components/icon';
import { ExporterTimeline } from '@services/models/exporter.models';
import { CoreModule } from '@shared/core.module';

import { ExporterCorner, ExporterMonitorBox, ExporterMonitorFrame } from '../exporter.models';
import { ExporterMonitorLayer, ExporterPoint, ExporterStageSize } from '../exporter.models';
import { ExporterTransformDrag, ExporterTransformMode, ExporterView } from '../exporter.models';
import { ExporterPlayback } from '../exporter.playback';
import { monitorBox, monitorFrame, timecode } from '../exporter.rules';
import { timelineDuration } from '../exporter.rules';
import { ExporterService } from '../exporter.service';
import { movedTransform, NUDGE_STEP, NUDGE_STEP_COARSE } from '../exporter.transform';
import { nudgedTransform, resizedTransform } from '../exporter.transform';
import { ExporterEditorSpectrum } from './spectrum.component';

interface ScrubRange {
  left: number;
  width: number;
}

const PERCENT = 100;

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

function hasClipId(clipId: string | undefined, layer: { clipId: string }): boolean {
  return layer.clipId === clipId;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-editor-monitor',
  host: { 'data-testid': 'exporter-editor-monitor', class: 'exp-monitor' },
  imports: [Icon, CoreModule, ExporterEditorSpectrum],
  templateUrl: './monitor.component.html',
})
export class ExporterEditorMonitor {
  private readonly exporter = inject(ExporterService);
  private readonly playback = inject(ExporterPlayback);
  private readonly videoElements = viewChildren<ElementRef<HTMLVideoElement>>('video');
  private readonly screen = viewChild<ElementRef<HTMLElement>>('screen');

  readonly projectId = input.required<number>();
  readonly view = computed(this.buildView.bind(this));
  readonly timeline = computed(this.buildTimeline.bind(this));
  readonly frame = computed(this.buildFrame.bind(this));
  readonly duration = computed(this.buildDuration.bind(this));
  readonly current = computed(this.buildCurrent.bind(this));
  readonly total = computed(this.buildTotal.bind(this));
  readonly ratio = computed(this.buildRatio.bind(this));
  readonly progress = computed(this.buildProgress.bind(this));
  readonly marks = computed(this.buildMarks.bind(this));
  readonly box = computed(this.buildBox.bind(this));
  readonly blank = computed(this.buildBlank.bind(this));
  readonly guides = signal(false);
  readonly corners: ExporterCorner[] = ['nw', 'ne', 'sw', 'se'];
  private scrubbing = false;
  private drag: ExporterTransformDrag | null = null;

  constructor() {
    effect(this.syncVideo.bind(this));
    effect(this.prepareSpectra.bind(this));
    inject(DestroyRef).onDestroy(this.release.bind(this));
  }

  togglePlay(): void {
    this.exporter.togglePlay(this.projectId());
  }

  step(frames: number): void {
    this.exporter.stepFrames(this.projectId(), frames);
  }

  edge(toEnd: boolean): void {
    this.exporter.seekEdge(this.projectId(), toEnd);
  }

  markIn(): void {
    this.exporter.markIn(this.projectId());
  }

  markOut(): void {
    this.exporter.markOut(this.projectId());
  }

  clearMarks(): void {
    this.exporter.clearMarks(this.projectId());
  }

  toggleGuides(): void {
    this.guides.set(!this.guides());
  }

  scrubStart(event: PointerEvent): void {
    const bar = event.currentTarget as HTMLElement;
    bar.setPointerCapture(event.pointerId);
    this.scrubbing = true;
    this.exporter.pause(this.projectId());
    this.scrubTo(bar, event.clientX);
  }

  scrubMove(event: PointerEvent): void {
    if (this.scrubbing) {
      this.scrubTo(event.currentTarget as HTMLElement, event.clientX);
    }
  }

  scrubEnd(): void {
    this.scrubbing = false;
  }

  startTransform(event: PointerEvent, mode: ExporterTransformMode): void {
    const box = this.box();
    const clip = this.exporter.selectedClip(this.projectId());
    if (!box || box.locked || !clip || event.button !== 0) {
      return;
    }
    event.stopPropagation();
    event.preventDefault();
    if (!this.exporter.beginDrag(this.projectId(), clip.id, 'move')) {
      return;
    }
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.drag = { mode, origin: clip, picture: box.picture, start: this.pointerOf(event) };
  }

  moveTransform(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag) {
      return;
    }
    const pointer = this.pointerOf(event);
    const stage = this.stageSize();
    const snap = !event.shiftKey;
    const patch =
      drag.mode === 'move'
        ? movedTransform(drag, pointer, stage, snap)
        : resizedTransform(drag, pointer, stage, snap);
    this.exporter.updateClip(this.projectId(), drag.origin.id, patch);
  }

  endTransform(): void {
    if (this.drag) {
      this.drag = null;
      this.exporter.endDrag(this.projectId());
    }
  }

  nudge(event: KeyboardEvent): void {
    const delta: [number, number] | undefined = ARROWS[event.key];
    const box = this.box();
    const clip = this.exporter.selectedClip(this.projectId());
    if (!delta || !box || box.locked || !clip) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const step = event.shiftKey ? NUDGE_STEP_COARSE : NUDGE_STEP;
    const patch = nudgedTransform(clip, delta[0] * step, delta[1] * step);
    this.exporter.updateClip(this.projectId(), clip.id, patch);
  }

  private pointerOf(event: PointerEvent): ExporterPoint {
    const rect = this.screen()?.nativeElement.getBoundingClientRect();
    return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
  }

  private stageSize(): ExporterStageSize {
    const rect = this.screen()?.nativeElement.getBoundingClientRect();
    return { width: rect?.width ?? 1, height: rect?.height ?? 1 };
  }

  private prepareSpectra(): void {
    const timeline = this.timeline();
    untracked(this.exporter.prepareSpectra.bind(this.exporter, this.projectId(), timeline));
  }

  private release(): void {
    this.exporter.pause(this.projectId());
  }

  private syncVideo(): void {
    const elements = this.videoElements();
    const layers = this.frame()?.layers ?? [];
    const playing = this.view().playing;
    untracked(this.syncLayers.bind(this, elements, layers, playing));
  }

  private syncLayers(
    elements: readonly ElementRef<HTMLVideoElement>[],
    layers: ExporterMonitorLayer[],
    playing: boolean,
  ): void {
    for (const reference of elements) {
      const element = reference.nativeElement;
      const source = layers.find(hasClipId.bind(null, element.dataset['clipId']))?.video;
      if (source) {
        this.playback.syncVideo(element, source, playing);
      }
    }
  }

  private scrubTo(bar: HTMLElement, clientX: number): void {
    const rect = bar.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    this.exporter.seek(this.projectId(), ratio * this.duration());
  }

  private buildView(): ExporterView {
    return this.exporter.viewOf(this.projectId());
  }

  private buildTimeline(): ExporterTimeline | null {
    return this.exporter.timelineOf(this.projectId());
  }

  private buildFrame(): ExporterMonitorFrame | null {
    const timeline = this.timeline();
    return timeline ? monitorFrame(timeline, this.view().playheadMs) : null;
  }

  private buildBox(): ExporterMonitorBox | null {
    const timeline = this.timeline();
    if (!timeline) {
      return null;
    }
    return monitorBox(
      timeline,
      this.exporter.selectedClip(this.projectId()),
      this.view().playheadMs,
    );
  }

  private buildBlank(): boolean {
    const frame = this.frame();
    return !!frame && frame.layers.length === 0 && !frame.title;
  }

  private buildDuration(): number {
    const timeline = this.timeline();
    return timeline ? timelineDuration(timeline) : 0;
  }

  private buildCurrent(): string {
    return timecode(this.view().playheadMs, this.timeline()?.sequence.fps ?? 24);
  }

  private buildTotal(): string {
    return timecode(this.duration(), this.timeline()?.sequence.fps ?? 24);
  }

  private buildRatio(): number {
    const sequence = this.timeline()?.sequence;
    return sequence ? sequence.width / sequence.height : 16 / 9;
  }

  private buildProgress(): number {
    const duration = this.duration();
    return duration > 0 ? (this.view().playheadMs / duration) * PERCENT : 0;
  }

  private buildMarks(): ScrubRange | null {
    const view = this.view();
    const duration = this.duration();
    if (duration <= 0 || (view.markInMs === null && view.markOutMs === null)) {
      return null;
    }
    const from = view.markInMs ?? 0;
    const to = view.markOutMs ?? duration;
    return { left: (from / duration) * PERCENT, width: ((to - from) / duration) * PERCENT };
  }
}
