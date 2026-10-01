import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Icon } from '@components/icon';
import { EncoderWaveform } from '@services/models/encoder.models';
import { CoreModule } from '@shared/core.module';

import { EncoderClipBox, EncoderClipDrag, EncoderClipEdge } from '../encoder.models';
import { EncoderTrackRow, EncoderView, EncoderViewport } from '../encoder.models';
import { MEDIA_ICONS, MEDIA_MIME, pxToMs, secondsText } from '../encoder.rules';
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

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-encoder-editor-track',
  host: { 'data-testid': 'encoder-editor-track', class: 'enc-tl-row' },
  imports: [Icon, CoreModule, EncoderEditorWave],
  templateUrl: './track.component.html',
})
export class EncoderEditorTrack {
  private readonly encoder = inject(EncoderService);

  readonly projectId = input.required<number>();
  readonly row = input.required<EncoderTrackRow>();
  readonly viewport = input.required<EncoderViewport>();
  readonly view = computed(this.buildView.bind(this));
  readonly waveforms = computed(this.buildWaveforms.bind(this));
  readonly dropping = signal(false);
  readonly mediaIcons = MEDIA_ICONS;
  readonly secondsText = secondsText;
  private active: ActiveDrag | null = null;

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
    }
  }

  clipMove(event: PointerEvent): void {
    if (!this.active) {
      return;
    }
    const delta = pxToMs(event.clientX - this.active.startX, this.view().pxPerSec);
    this.encoder.applyDrag(this.projectId(), this.active.drag, delta);
  }

  clipUp(): void {
    if (this.active) {
      this.active = null;
      this.encoder.endDrag(this.projectId());
    }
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
