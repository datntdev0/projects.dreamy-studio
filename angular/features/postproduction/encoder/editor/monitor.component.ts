import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect } from '@angular/core';
import { ElementRef, inject, input, signal, untracked, viewChild } from '@angular/core';
import { Icon } from '@components/icon';
import { EncoderTimeline } from '@services/models/encoder.models';
import { CoreModule } from '@shared/core.module';

import { EncoderMonitorFrame, EncoderView } from '../encoder.models';
import { EncoderPlayback } from '../encoder.playback';
import { monitorFrame, timecode, timelineDuration } from '../encoder.rules';
import { EncoderService } from '../encoder.service';

interface ScrubRange {
  left: number;
  width: number;
}

const PERCENT = 100;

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
  private readonly videoElement = viewChild<ElementRef<HTMLVideoElement>>('video');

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
  readonly guides = signal(false);
  private scrubbing = false;

  constructor() {
    effect(this.syncVideo.bind(this));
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

  private release(): void {
    this.encoder.pause(this.projectId());
  }

  private syncVideo(): void {
    const element = this.videoElement()?.nativeElement;
    const source = this.frame()?.video;
    const playing = this.view().playing;
    if (element && source) {
      untracked(this.playback.syncVideo.bind(this.playback, element, source, playing));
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
