import { afterNextRender, ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { DestroyRef, effect } from '@angular/core';
import { ElementRef, inject, input, signal, untracked, viewChild } from '@angular/core';
import { viewChildren } from '@angular/core';
import { Icon } from '@components/icon';
import { EncoderSpectrumFrameRequest, EncoderTimeline } from '@services/models/encoder.models';
import { CoreModule } from '@shared/core.module';

import { EncoderCorner, EncoderMonitorBox, EncoderMonitorFrame } from '../encoder.models';
import { EncoderMonitorLayer, EncoderMonitorSpectrum } from '../encoder.models';
import { EncoderPoint, EncoderSpectrumHandles, EncoderStageSize } from '../encoder.models';
import { EncoderTransformDrag, EncoderTransformMode, EncoderView } from '../encoder.models';
import { EncoderPlayback } from '../encoder.playback';
import { monitorBox, monitorFrame, spectrumHandles, timecode } from '../encoder.rules';
import { timelineDuration } from '../encoder.rules';
import { EncoderService } from '../encoder.service';
import { EncoderSpectrumPointEnd, patchSpectrum } from '../encoder.spectrum';
import { EncoderSpectrumPreview, previewRequest } from '../encoder.spectrum-preview';
import { movedTransform, NUDGE_STEP, NUDGE_STEP_COARSE } from '../encoder.transform';
import { nudgedTransform, resizedTransform } from '../encoder.transform';

interface ScrubRange {
  left: number;
  width: number;
}

const PERCENT = 100;
const POINT_PRECISION = 10;

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

function hasClipId(clipId: string | undefined, layer: { clipId: string }): boolean {
  return layer.clipId === clipId;
}

function clipIdOf(layer: EncoderMonitorSpectrum): string {
  return layer.clipId;
}

function percentOf(pixels: number, extent: number): number {
  const ratio = extent > 0 ? pixels / extent : 0;
  return Math.round(Math.min(1, Math.max(0, ratio)) * PERCENT * POINT_PRECISION) / POINT_PRECISION;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-encoder-editor-monitor',
  host: { 'data-testid': 'encoder-editor-monitor', class: 'enc-monitor' },
  imports: [Icon, CoreModule],
  templateUrl: './monitor.component.html',
})
export class EncoderEditorMonitor {
  private readonly encoder = inject(EncoderService);
  private readonly playback = inject(EncoderPlayback);
  private readonly videoElements = viewChildren<ElementRef<HTMLVideoElement>>('video');
  private readonly screen = viewChild<ElementRef<HTMLElement>>('screen');
  private readonly spectrumCanvases = viewChildren<ElementRef<HTMLCanvasElement>>('spectrum');
  private readonly screenSize = signal<EncoderStageSize>({ width: 0, height: 0 });
  private readonly preview = new EncoderSpectrumPreview(this.fetchSpectrum.bind(this));
  private resizeObserver: ResizeObserver | null = null;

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
  readonly handles = computed(this.buildHandles.bind(this));
  readonly blank = computed(this.buildBlank.bind(this));
  readonly guides = signal(false);
  readonly corners: EncoderCorner[] = ['nw', 'ne', 'sw', 'se'];
  private scrubbing = false;
  private drag: EncoderTransformDrag | null = null;
  private pointDrag: EncoderSpectrumPointEnd | null = null;

  constructor() {
    effect(this.syncVideo.bind(this));
    effect(this.syncSpectra.bind(this));
    afterNextRender(this.observeScreen.bind(this));
    inject(DestroyRef).onDestroy(this.release.bind(this));
  }

  togglePlay(): void {
    this.encoder.togglePlay(this.projectId());
  }

  step(frames: number): void {
    this.encoder.stepFrames(this.projectId(), frames);
  }

  edge(toEnd: boolean): void {
    this.encoder.seekEdge(this.projectId(), toEnd);
  }

  markIn(): void {
    this.encoder.markIn(this.projectId());
  }

  markOut(): void {
    this.encoder.markOut(this.projectId());
  }

  clearMarks(): void {
    this.encoder.clearMarks(this.projectId());
  }

  toggleGuides(): void {
    this.guides.set(!this.guides());
  }

  scrubStart(event: PointerEvent): void {
    const bar = event.currentTarget as HTMLElement;
    bar.setPointerCapture(event.pointerId);
    this.scrubbing = true;
    this.encoder.pause(this.projectId());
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

  startTransform(event: PointerEvent, mode: EncoderTransformMode): void {
    const box = this.box();
    const clip = this.encoder.selectedClip(this.projectId());
    if (!box || box.locked || !clip || event.button !== 0) {
      return;
    }
    event.stopPropagation();
    event.preventDefault();
    if (!this.encoder.beginDrag(this.projectId(), clip.id, 'move')) {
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
    this.encoder.updateClip(this.projectId(), drag.origin.id, patch);
  }

  endTransform(): void {
    if (this.drag) {
      this.drag = null;
      this.encoder.endDrag(this.projectId());
    }
  }

  startPoint(event: PointerEvent, end: EncoderSpectrumPointEnd): void {
    const handles = this.handles();
    if (!handles || handles.locked || event.button !== 0) {
      return;
    }
    event.stopPropagation();
    event.preventDefault();
    if (!this.encoder.beginDrag(this.projectId(), handles.clipId, 'move')) {
      return;
    }
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.pointDrag = end;
  }

  movePoint(event: PointerEvent): void {
    const clip = this.pointDrag ? this.encoder.selectedClip(this.projectId()) : null;
    if (!clip?.spectrum) {
      return;
    }
    const pointer = this.pointerOf(event);
    const stage = this.stageSize();
    const x = percentOf(pointer.x, stage.width);
    const y = percentOf(pointer.y, stage.height);
    const patch = this.pointDrag === 'start' ? { startX: x, startY: y } : { endX: x, endY: y };
    this.encoder.updateClip(this.projectId(), clip.id, {
      spectrum: patchSpectrum(clip.spectrum, patch),
    });
  }

  endPoint(): void {
    if (this.pointDrag) {
      this.pointDrag = null;
      this.encoder.endDrag(this.projectId());
    }
  }

  nudge(event: KeyboardEvent): void {
    const delta: [number, number] | undefined = ARROWS[event.key];
    const box = this.box();
    const clip = this.encoder.selectedClip(this.projectId());
    if (!delta || !box || box.locked || !clip) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const step = event.shiftKey ? NUDGE_STEP_COARSE : NUDGE_STEP;
    const patch = nudgedTransform(clip, delta[0] * step, delta[1] * step);
    this.encoder.updateClip(this.projectId(), clip.id, patch);
  }

  private pointerOf(event: PointerEvent): EncoderPoint {
    const rect = this.screen()?.nativeElement.getBoundingClientRect();
    return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
  }

  private stageSize(): EncoderStageSize {
    const rect = this.screen()?.nativeElement.getBoundingClientRect();
    return { width: rect?.width ?? 1, height: rect?.height ?? 1 };
  }

  private release(): void {
    this.resizeObserver?.disconnect();
    this.encoder.pause(this.projectId());
  }

  private observeScreen(): void {
    const element = this.screen()?.nativeElement;
    if (!element || typeof ResizeObserver === 'undefined') {
      return;
    }
    this.resizeObserver = new ResizeObserver(this.resized.bind(this));
    this.resizeObserver.observe(element);
  }

  private resized(entries: ResizeObserverEntry[]): void {
    const rect = entries[entries.length - 1]?.contentRect;
    if (rect) {
      this.screenSize.set({ width: rect.width, height: rect.height });
    }
  }

  private fetchSpectrum(request: EncoderSpectrumFrameRequest): Promise<ArrayBuffer> {
    return this.encoder.spectrumFrame(this.projectId(), request);
  }

  private syncSpectra(): void {
    const canvases = this.spectrumCanvases();
    const spectra = this.frame()?.spectra ?? [];
    const size = this.screenSize();
    const referenceHeight = this.timeline()?.sequence.height ?? 0;
    untracked(this.drawSpectra.bind(this, canvases, spectra, size, referenceHeight));
  }

  private drawSpectra(
    canvases: readonly ElementRef<HTMLCanvasElement>[],
    spectra: EncoderMonitorSpectrum[],
    size: EncoderStageSize,
    referenceHeight: number,
  ): void {
    this.preview.retain(spectra.map(clipIdOf));
    for (const reference of canvases) {
      const canvas = reference.nativeElement;
      const layer = spectra.find(hasClipId.bind(null, canvas.dataset['clipId']));
      const request = layer
        ? previewRequest(layer, size.width, size.height, referenceHeight)
        : null;
      if (layer && request) {
        this.preview.draw(layer.clipId, canvas, request);
      }
    }
  }

  private syncVideo(): void {
    const elements = this.videoElements();
    const layers = this.frame()?.layers ?? [];
    const playing = this.view().playing;
    untracked(this.syncLayers.bind(this, elements, layers, playing));
  }

  private syncLayers(
    elements: readonly ElementRef<HTMLVideoElement>[],
    layers: EncoderMonitorLayer[],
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
    this.encoder.seek(this.projectId(), ratio * this.duration());
  }

  private buildView(): EncoderView {
    return this.encoder.viewOf(this.projectId());
  }

  private buildTimeline(): EncoderTimeline | null {
    return this.encoder.timelineOf(this.projectId());
  }

  private buildFrame(): EncoderMonitorFrame | null {
    const timeline = this.timeline();
    return timeline ? monitorFrame(timeline, this.view().playheadMs) : null;
  }

  private buildBox(): EncoderMonitorBox | null {
    const timeline = this.timeline();
    if (!timeline) {
      return null;
    }
    return monitorBox(
      timeline,
      this.encoder.selectedClip(this.projectId()),
      this.view().playheadMs,
    );
  }

  private buildHandles(): EncoderSpectrumHandles | null {
    const timeline = this.timeline();
    if (!timeline) {
      return null;
    }
    return spectrumHandles(
      timeline,
      this.encoder.selectedClip(this.projectId()),
      this.view().playheadMs,
    );
  }

  private buildBlank(): boolean {
    const frame = this.frame();
    return !!frame && frame.layers.length === 0 && frame.spectra.length === 0 && !frame.title;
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
