import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { ExporterClip, ExporterFit, ExporterMedia } from '@services/models/exporter.models';
import { ExporterMotion } from '@services/models/exporter.models';
import { ExporterTimeline, ExporterTransition } from '@services/models/exporter.models';
import { CoreModule } from '@shared/core.module';
import { fieldValue } from '@shared/utils/dom';

import { clipEnd, fitKey, FITS, kindKey, MEDIA_ICONS, mediaById } from '../exporter.rules';
import { MIN_CLIP_MS, motionKey } from '../exporter.rules';
import { MOTIONS, shortTime, SOURCE_ICONS, sourceKey, timecode } from '../exporter.rules';
import { timelineDuration } from '../exporter.rules';
import { trackById, trackCodes, transitionKey, TRANSITIONS } from '../exporter.rules';
import { ExporterService } from '../exporter.service';
import { FRAME_RATES, parseResolution, RESOLUTIONS } from '../exporter.settings';
import { clampField, ExporterTransformField, SCALE_DEFAULT } from '../exporter.transform';
import { TRANSFORM_CONTROLS } from '../exporter.transform';

interface ClipDetail {
  clip: ExporterClip;
  media: ExporterMedia;
  trackCode: string;
  start: string;
  end: string;
  visual: boolean;
  transformable: boolean;
  audible: boolean;
  locked: boolean;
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
  selector: 'app-exporter-editor-inspector-panel',
  host: { 'data-testid': 'exporter-editor-inspector-panel', class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './inspector.panel.html',
})
export class ExporterEditorInspectorPanel {
  private readonly exporter = inject(ExporterService);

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

  setDuration(clip: ExporterClip, event: Event): void {
    const ms = Math.max(MIN_CLIP_MS, Math.round(Number(fieldValue(event)) * SECOND));
    this.update(clip, { durationMs: ms });
  }

  setNumber(clip: ExporterClip, field: ClipNumberField, event: Event): void {
    this.update(clip, { [field]: Number(fieldValue(event)) });
  }

  setFit(clip: ExporterClip, event: Event): void {
    this.update(clip, { fit: fieldValue(event) as ExporterFit });
  }

  setTransform(clip: ExporterClip, field: ExporterTransformField, event: Event): void {
    this.update(clip, { [field]: clampField(field, Number(fieldValue(event))) });
  }

  resetTransform(clip: ExporterClip): void {
    this.update(clip, { x: 0, y: 0, scale: SCALE_DEFAULT });
  }

  setMotion(clip: ExporterClip, event: Event): void {
    this.update(clip, { motion: fieldValue(event) as ExporterMotion });
  }

  setTransition(clip: ExporterClip, event: Event): void {
    this.update(clip, { transition: fieldValue(event) as ExporterTransition });
  }

  setText(clip: ExporterClip, event: Event): void {
    this.update(clip, { text: fieldValue(event) });
  }

  setResolution(event: Event): void {
    this.exporter.updateSequence(this.projectId(), parseResolution(fieldValue(event)));
  }

  setFps(event: Event): void {
    this.exporter.updateSequence(this.projectId(), { fps: Number(fieldValue(event)) });
  }

  seekTo(ms: number): void {
    this.exporter.seek(this.projectId(), ms);
  }

  split(): void {
    this.exporter.splitAtPlayhead(this.projectId());
  }

  remove(): void {
    this.exporter.deleteSelected(this.projectId(), false);
  }

  private update(clip: ExporterClip, patch: Partial<ExporterClip>): void {
    this.exporter.updateClip(this.projectId(), clip.id, patch);
  }

  private buildTimeline(): ExporterTimeline | null {
    return this.exporter.timelineOf(this.projectId());
  }

  private buildDetail(): ClipDetail | null {
    const timeline = this.timeline();
    const clip = this.exporter.selectedClip(this.projectId());
    const media = timeline && clip ? mediaById(timeline, clip.mediaId) : null;
    if (!timeline || !clip || !media) {
      return null;
    }
    const fps = timeline.sequence.fps;
    const index = timeline.tracks.findIndex(hasTrackId.bind(null, clip.trackId));
    const track = trackById(timeline, clip.trackId);
    return {
      clip,
      media,
      trackCode: trackCodes(timeline.tracks)[index] ?? '',
      start: timecode(clip.startMs, fps),
      end: timecode(clipEnd(clip), fps),
      visual: media.kind !== 'audio',
      transformable: media.kind === 'image' || media.kind === 'video',
      audible: media.kind === 'audio' || (media.kind === 'video' && !media.frames),
      locked: track?.locked ?? false,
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
