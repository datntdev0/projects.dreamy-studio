import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption, toPickerOptions } from '@components/picker';
import { ExporterClip, ExporterFit, ExporterMedia } from '@services/models/exporter.models';
import { ExporterMotion } from '@services/models/exporter.models';
import { ExporterTimeline, ExporterTransition } from '@services/models/exporter.models';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { fieldValue } from '@shared/utils/dom';

import { ExporterNumberField } from '../_components/number-field.component';
import { ExporterSliderField } from '../_components/slider-field.component';
import { clipEnd, fitKey, FITS, MEDIA_ICONS, mediaBackground, mediaById } from '../exporter.rules';
import { isVisualMedia, MIN_CLIP_MS, motionKey } from '../exporter.rules';
import { MOTIONS, shortTime, sourceKey, timecode } from '../exporter.rules';
import { isRetimable, SPEED_MAX, SPEED_MIN, timelineDuration } from '../exporter.rules';
import { trackById, trackCodes, transitionKey, TRANSITIONS } from '../exporter.rules';
import { ExporterService } from '../exporter.service';
import { FRAME_RATES, parseResolution, pickerOptionsOf, RESOLUTIONS } from '../exporter.settings';
import { clampField, ExporterTransformField, SCALE_DEFAULT } from '../exporter.transform';
import { TRANSFORM_CONTROLS } from '../exporter.transform';

interface ClipDetail {
  clip: ExporterClip;
  media: ExporterMedia;
  trackCode: string;
  start: string;
  end: string;
  visual: boolean;
  hasMotion: boolean;
  transformable: boolean;
  retimable: boolean;
  audible: boolean;
  locked: boolean;
  thumb: string | null;
  origin: string;
  transformed: boolean;
}

interface SequenceDetail {
  resolution: string;
  fps: string;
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
  imports: [Icon, CoreModule, Picker, ExporterNumberField, ExporterSliderField],
  templateUrl: './inspector.panel.html',
})
export class ExporterEditorInspectorPanel {
  private readonly exporter = inject(ExporterService);
  private readonly language = inject(LanguageService);

  readonly projectId = input.required<number>();
  readonly timeline = computed(this.buildTimeline.bind(this));
  readonly detail = computed(this.buildDetail.bind(this));
  readonly sequence = computed(this.buildSequence.bind(this));
  readonly motionOptions = computed(this.buildMotionOptions.bind(this));
  readonly fitOptions = computed(this.buildFitOptions.bind(this));
  readonly transitionOptions = computed(this.buildTransitionOptions.bind(this));
  readonly transformControls = TRANSFORM_CONTROLS;
  readonly resolutionOptions = pickerOptionsOf(RESOLUTIONS);
  readonly frameRateOptions = pickerOptionsOf(FRAME_RATES);
  readonly mediaIcons = MEDIA_ICONS;
  readonly minSeconds = MIN_CLIP_MS / SECOND;
  readonly speedMin = SPEED_MIN;
  readonly speedMax = SPEED_MAX;

  seconds(ms: number): number {
    return ms / SECOND;
  }

  setDuration(clip: ExporterClip, seconds: number): void {
    const ms = Math.max(MIN_CLIP_MS, Math.round(seconds * SECOND));
    this.update(clip, { durationMs: ms });
  }

  setSpeed(clip: ExporterClip, speed: number): void {
    this.exporter.setSpeed(this.projectId(), clip.id, speed);
  }

  setNumber(clip: ExporterClip, field: ClipNumberField, value: number): void {
    this.update(clip, { [field]: value });
  }

  setFit(clip: ExporterClip, value: string): void {
    this.update(clip, { fit: value as ExporterFit });
  }

  setTransform(clip: ExporterClip, field: ExporterTransformField, value: number): void {
    this.update(clip, { [field]: clampField(field, value) });
  }

  resetTransform(clip: ExporterClip): void {
    this.update(clip, { x: 0, y: 0, scale: SCALE_DEFAULT });
  }

  setMotion(clip: ExporterClip, value: string): void {
    this.update(clip, { motion: value as ExporterMotion });
  }

  setTransition(clip: ExporterClip, value: string): void {
    this.update(clip, { transition: value as ExporterTransition });
  }

  setText(clip: ExporterClip, event: Event): void {
    this.update(clip, { text: fieldValue(event) });
  }

  setResolution(value: string): void {
    this.exporter.updateSequence(this.projectId(), parseResolution(value));
  }

  setFps(value: string): void {
    this.exporter.updateSequence(this.projectId(), { fps: Number(value) });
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

  private buildMotionOptions(): PickerOption[] {
    return toPickerOptions(MOTIONS, this.motionLabel.bind(this));
  }

  private buildFitOptions(): PickerOption[] {
    return toPickerOptions(FITS, this.fitLabel.bind(this));
  }

  private buildTransitionOptions(): PickerOption[] {
    return toPickerOptions(TRANSITIONS, this.transitionLabel.bind(this));
  }

  private motionLabel(motion: ExporterMotion): string {
    return this.language.translate(motionKey(motion));
  }

  private fitLabel(fit: ExporterFit): string {
    return this.language.translate(fitKey(fit));
  }

  private transitionLabel(transition: ExporterTransition): string {
    return this.language.translate(transitionKey(transition));
  }

  private originOf(media: ExporterMedia): string {
    const source = this.language.translate(sourceKey(media.source));
    return media.group && media.group !== source ? `${source} · ${media.group}` : source;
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
      hasMotion: media.kind === 'image' || media.kind === 'video',
      transformable: isVisualMedia(media),
      retimable: isRetimable(media),
      audible: media.kind === 'audio' || (media.kind === 'video' && !media.frames),
      locked: track?.locked ?? false,
      thumb: mediaBackground(media),
      origin: this.originOf(media),
      transformed: clip.x !== 0 || clip.y !== 0 || clip.scale !== SCALE_DEFAULT,
    };
  }

  private buildSequence(): SequenceDetail | null {
    const timeline = this.timeline();
    if (!timeline) {
      return null;
    }
    return {
      resolution: `${timeline.sequence.width}x${timeline.sequence.height}`,
      fps: String(timeline.sequence.fps),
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
