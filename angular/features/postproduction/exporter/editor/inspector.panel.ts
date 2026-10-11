import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { EncoderClip, EncoderFit, EncoderMedia } from '@services/models/encoder.models';
import { EncoderMotion } from '@services/models/encoder.models';
import { EncoderTimeline, EncoderTransition } from '@services/models/encoder.models';
import { CoreModule } from '@shared/core.module';
import { fieldValue } from '@shared/utils/dom';

import { FRAME_RATES, parseResolution, RESOLUTIONS } from '../encoder.export';
import { clipEnd, fitKey, FITS, kindKey, MEDIA_ICONS, mediaById } from '../encoder.rules';
import { MIN_CLIP_MS, motionKey } from '../encoder.rules';
import { MOTIONS, shortTime, SOURCE_ICONS, sourceKey, timecode } from '../encoder.rules';
import { timelineDuration } from '../encoder.rules';
import { trackById, trackCodes, transitionKey, TRANSITIONS } from '../encoder.rules';
import { EncoderService } from '../encoder.service';
import { clampField, EncoderTransformField, SCALE_DEFAULT } from '../encoder.transform';
import { TRANSFORM_CONTROLS } from '../encoder.transform';
import { EncoderEditorSpectrum } from './spectrum.component';

interface ClipDetail {
  clip: EncoderClip;
  media: EncoderMedia;
  trackCode: string;
  start: string;
  end: string;
  visual: boolean;
  transformable: boolean;
  audible: boolean;
  locked: boolean;
  spectrum: boolean;
  spectrumSource: boolean;
  canSpectrum: boolean;
}

interface SequenceDetail {
  resolution: string;
  fps: number;
  duration: string;
  clips: number;
  tracks: number;
  media: number;
}

const SECOND = 1000;

type ClipNumberField = 'opacity' | 'volume' | 'transitionMs';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-encoder-editor-inspector-panel',
  host: { 'data-testid': 'encoder-editor-inspector-panel', class: 'contents' },
  imports: [Icon, CoreModule, EncoderEditorSpectrum],
  templateUrl: './inspector.panel.html',
})
export class EncoderEditorInspectorPanel {
  private readonly encoder = inject(EncoderService);

  readonly projectId = input.required<number>();
  readonly timeline = computed(this.buildTimeline.bind(this));
  readonly detail = computed(this.buildDetail.bind(this));
  readonly sequence = computed(this.buildSequence.bind(this));
  readonly motions = MOTIONS;
  readonly fits = FITS;
  readonly transformControls = TRANSFORM_CONTROLS;
  readonly transitions = TRANSITIONS;
  readonly resolutions = RESOLUTIONS;
  readonly frameRates = FRAME_RATES;
  readonly mediaIcons = MEDIA_ICONS;
  readonly sourceIcons = SOURCE_ICONS;
  readonly motionKey = motionKey;
  readonly fitKey = fitKey;
  readonly transitionKey = transitionKey;
  readonly kindKey = kindKey;
  readonly sourceKey = sourceKey;

  seconds(ms: number): string {
    return (ms / SECOND).toFixed(2);
  }

  setDuration(clip: EncoderClip, event: Event): void {
    const ms = Math.max(MIN_CLIP_MS, Math.round(Number(fieldValue(event)) * SECOND));
    this.update(clip, { durationMs: ms });
  }

  setNumber(clip: EncoderClip, field: ClipNumberField, event: Event): void {
    this.update(clip, { [field]: Number(fieldValue(event)) });
  }

  setFit(clip: EncoderClip, event: Event): void {
    this.update(clip, { fit: fieldValue(event) as EncoderFit });
  }

  setTransform(clip: EncoderClip, field: EncoderTransformField, event: Event): void {
    this.update(clip, { [field]: clampField(field, Number(fieldValue(event))) });
  }

  resetTransform(clip: EncoderClip): void {
    this.update(clip, { x: 0, y: 0, scale: SCALE_DEFAULT });
  }

  setMotion(clip: EncoderClip, event: Event): void {
    this.update(clip, { motion: fieldValue(event) as EncoderMotion });
  }

  setTransition(clip: EncoderClip, event: Event): void {
    this.update(clip, { transition: fieldValue(event) as EncoderTransition });
  }

  setText(clip: EncoderClip, event: Event): void {
    this.update(clip, { text: fieldValue(event) });
  }

  setResolution(event: Event): void {
    this.encoder.updateSequence(this.projectId(), parseResolution(fieldValue(event)));
  }

  setFps(event: Event): void {
    this.encoder.updateSequence(this.projectId(), { fps: Number(fieldValue(event)) });
  }

  seekTo(ms: number): void {
    this.encoder.seek(this.projectId(), ms);
  }

  split(): void {
    this.encoder.splitAtPlayhead(this.projectId());
  }

  createSpectrum(clip: EncoderClip): void {
    this.encoder.createSpectrum(this.projectId(), clip.trackId);
  }

  remove(): void {
    this.encoder.deleteSelected(this.projectId(), false);
  }

  private update(clip: EncoderClip, patch: Partial<EncoderClip>): void {
    this.encoder.updateClip(this.projectId(), clip.id, patch);
  }

  private buildTimeline(): EncoderTimeline | null {
    return this.encoder.timelineOf(this.projectId());
  }

  private buildDetail(): ClipDetail | null {
    const timeline = this.timeline();
    const clip = this.encoder.selectedClip(this.projectId());
    const media = timeline && clip ? mediaById(timeline, clip.mediaId) : null;
    if (!timeline || !clip || !media) {
      return null;
    }
    const fps = timeline.sequence.fps;
    const index = timeline.tracks.findIndex(hasTrackId.bind(null, clip.trackId));
    const track = trackById(timeline, clip.trackId);
    const spectrumSource = media.kind === 'audio' && track?.kind === 'audio';
    return {
      clip,
      media,
      trackCode: trackCodes(timeline.tracks)[index] ?? '',
      start: timecode(clip.startMs, fps),
      end: timecode(clipEnd(clip), fps),
      visual: media.kind !== 'audio',
      transformable: media.kind === 'image' || media.kind === 'video',
      audible: media.kind === 'audio' || media.kind === 'video',
      locked: track?.locked ?? false,
      spectrum: media.kind === 'spectrum',
      spectrumSource,
      canSpectrum: spectrumSource && this.encoder.canCreateSpectrum(this.projectId(), clip.trackId),
    };
  }

  private buildSequence(): SequenceDetail | null {
    const timeline = this.timeline();
    if (!timeline) {
      return null;
    }
    return {
      resolution: `${timeline.sequence.width}x${timeline.sequence.height}`,
      fps: timeline.sequence.fps,
      duration: shortTime(timelineDuration(timeline)),
      clips: timeline.clips.length,
      tracks: timeline.tracks.length,
      media: timeline.media.length,
    };
  }
}

function hasTrackId(id: string, track: { id: string }): boolean {
  return track.id === id;
}
