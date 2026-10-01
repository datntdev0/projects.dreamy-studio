import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { signal } from '@angular/core';
import { untracked } from '@angular/core';
import { Icon } from '@components/icon';
import { SegmentOption, Segments } from '@components/segments';
import { EncoderAcceleration, EncoderAudioCodec } from '@services/models/encoder.models';
import { EncoderContainer, EncoderExportSettings } from '@services/models/encoder.models';
import { EncoderHardware } from '@services/models/encoder.models';
import { EncoderRange, EncoderRateMode, EncoderTimeline } from '@services/models/encoder.models';
import { EncoderVideoCodec } from '@services/models/encoder.models';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { fieldChecked, fieldValue } from '@shared/utils/dom';
import { formatBytes } from '@shared/utils/format';

import { EncoderDialogsService } from '../encoder.dialogs.service';
import { AUDIO_BITRATES, AUDIO_CODECS, CONTAINERS, estimateBytes } from '../encoder.export';
import { canEncodeWith, hardwareFor, motionShare } from '../encoder.export';
import { normalizeAcceleration, resolveAuto, supportsHardware } from '../encoder.export';
import { EXPORT_PRESETS } from '../encoder.export';
import { containerPatch, exportDefaults, extensionOf } from '../encoder.export';
import { FRAME_RATES, hasVideo } from '../encoder.export';
import { isAudioContainer, rangeSettings } from '../encoder.export';
import { LOUDNESS_TARGETS } from '../encoder.export';
import { parseResolution, rangeDuration, RESOLUTIONS, settingsSummary } from '../encoder.export';
import { VIDEO_CODECS, withPreset } from '../encoder.export';
import { EncoderMonitorFrame } from '../encoder.models';
import { monitorFrame, shortTime, timecode } from '../encoder.rules';
import { EncoderService } from '../encoder.service';

const POSTER_RATIO = 0.3;
const HARDWARE_ORDER: EncoderHardware['id'][] = ['cpu', 'nvenc', 'qsv', 'amf'];

function slug(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

interface AccelerationOption {
  value: EncoderAcceleration;
  label: string;
  disabled: boolean;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-encoder-export-dialog',
  host: { 'data-testid': 'encoder-export-dialog' },
  imports: [Icon, CoreModule, Segments],
  templateUrl: './export.dialog.html',
})
export class EncoderExportDialog {
  private readonly encoder = inject(EncoderService);
  private readonly dialogs = inject(EncoderDialogsService);
  private readonly projects = inject(ProjectContextService);
  private readonly language = inject(LanguageService);

  readonly projectId = computed(this.buildProjectId.bind(this));
  readonly timeline = computed(this.buildTimeline.bind(this));
  readonly settings = signal<EncoderExportSettings | null>(null);
  readonly video = computed(this.buildVideo.bind(this));
  readonly audioOnly = computed(this.buildAudioOnly.bind(this));
  readonly duration = computed(this.buildDuration.bind(this));
  readonly estimate = computed(this.buildEstimate.bind(this));
  readonly summary = computed(this.buildSummary.bind(this));
  readonly poster = computed(this.buildPoster.bind(this));
  readonly rangeText = computed(this.buildRangeText.bind(this));
  readonly hasMarks = computed(this.buildHasMarks.bind(this));
  readonly rateOptions = computed(this.buildRateOptions.bind(this));
  readonly rangeOptions = computed(this.buildRangeOptions.bind(this));
  readonly accelerationOptions = computed(this.buildAccelerationOptions.bind(this));
  readonly accelerationEnabled = computed(this.buildAccelerationEnabled.bind(this));
  readonly presets = EXPORT_PRESETS;
  readonly containers = CONTAINERS;
  readonly videoCodecs = VIDEO_CODECS;
  readonly audioCodecs = AUDIO_CODECS;
  readonly resolutions = RESOLUTIONS;
  readonly frameRates = FRAME_RATES;
  readonly audioBitrates = AUDIO_BITRATES;
  readonly loudnessTargets = LOUDNESS_TARGETS;
  readonly extensionOf = extensionOf;

  constructor() {
    effect(this.syncSettings.bind(this));
  }

  close(): void {
    this.dialogs.close();
  }

  pickPreset(presetId: string): void {
    this.patchWith(withPreset(this.current(), presetId));
  }

  setFileName(event: Event): void {
    this.patch({ fileName: fieldValue(event) });
  }

  setContainer(event: Event): void {
    this.patch(containerPatch(this.current(), fieldValue(event) as EncoderContainer));
  }

  setVideoCodec(event: Event): void {
    this.patch({ videoCodec: fieldValue(event) as EncoderVideoCodec });
  }

  setAcceleration(event: Event): void {
    this.patch({ acceleration: fieldValue(event) as EncoderAcceleration });
  }

  setResolution(event: Event): void {
    this.patch(parseResolution(fieldValue(event)));
  }

  setFps(event: Event): void {
    this.patch({ fps: Number(fieldValue(event)) });
  }

  setRateMode(value: string): void {
    this.patch({ rateMode: value as EncoderRateMode });
  }

  setNumber(field: 'crf' | 'bitrateKbps' | 'audioKbps' | 'loudness', event: Event): void {
    this.patch({ [field]: Number(fieldValue(event)) });
  }

  setAudioCodec(event: Event): void {
    this.patch({ audioCodec: fieldValue(event) as EncoderAudioCodec });
  }

  setRange(value: string): void {
    const projectId = this.projectId();
    const timeline = this.timeline();
    if (projectId !== null && timeline) {
      const view = this.encoder.viewOf(projectId);
      this.patch(rangeSettings(timeline, view, value as EncoderRange));
    }
  }

  setFlag(field: 'burnSubtitles' | 'sidecarSubtitles', event: Event): void {
    this.patch({ [field]: fieldChecked(event) });
  }

  resolutionOf(settings: EncoderExportSettings): string {
    return `${settings.width}x${settings.height}`;
  }

  submit(): void {
    const projectId = this.projectId();
    const settings = this.settings();
    if (projectId === null || !settings || !settings.fileName.trim()) {
      return;
    }
    void this.encoder.render(projectId, { ...settings, fileName: settings.fileName.trim() });
    this.close();
  }

  private current(): EncoderExportSettings {
    return this.settings() as EncoderExportSettings;
  }

  private patch(patch: Partial<EncoderExportSettings>): void {
    this.patchWith({ ...this.current(), ...patch });
  }

  private patchWith(settings: EncoderExportSettings): void {
    this.settings.set(normalizeAcceleration(settings, this.encoder.hardware()));
  }

  private buildProjectId(): number | null {
    return this.dialogs.projectIdOf('export');
  }

  private buildTimeline(): EncoderTimeline | null {
    const projectId = this.projectId();
    return projectId === null ? null : this.encoder.timelineOf(projectId);
  }

  private buildVideo(): boolean {
    const settings = this.settings();
    return settings ? hasVideo(settings) : false;
  }

  private buildAudioOnly(): boolean {
    const settings = this.settings();
    return settings ? isAudioContainer(settings.container) : false;
  }

  private buildDuration(): number {
    const settings = this.settings();
    const timeline = this.timeline();
    return settings && timeline ? rangeDuration(settings, timeline) : 0;
  }

  private buildEstimate(): string {
    const settings = this.settings();
    const timeline = this.timeline();
    if (!settings || !timeline) {
      return '';
    }
    return formatBytes(estimateBytes(settings, this.duration(), motionShare(timeline)));
  }

  private buildSummary(): string {
    const settings = this.settings();
    return settings ? settingsSummary(settings) : '';
  }

  private buildPoster(): EncoderMonitorFrame | null {
    const timeline = this.timeline();
    const settings = this.settings();
    if (!timeline || !settings) {
      return null;
    }
    const from = settings.range === 'marks' ? settings.rangeInMs : 0;
    return monitorFrame(timeline, from + this.duration() * POSTER_RATIO);
  }

  private buildRangeText(): string {
    const settings = this.settings();
    const fps = this.timeline()?.sequence.fps ?? 24;
    if (!settings || settings.range === 'all') {
      return shortTime(this.duration());
    }
    return `${timecode(settings.rangeInMs, fps)} → ${timecode(settings.rangeOutMs, fps)}`;
  }

  private buildHasMarks(): boolean {
    const projectId = this.projectId();
    if (projectId === null) {
      return false;
    }
    const view = this.encoder.viewOf(projectId);
    return view.markInMs !== null || view.markOutMs !== null;
  }

  private buildRateOptions(): SegmentOption[] {
    return [
      { value: 'crf', label: this.language.translate('encoder.export.rate.crf') },
      { value: 'vbr', label: this.language.translate('encoder.export.rate.vbr') },
    ];
  }

  private buildRangeOptions(): SegmentOption[] {
    return [
      { value: 'all', label: this.language.translate('encoder.export.range.all') },
      {
        value: 'marks',
        label: this.language.translate('encoder.export.range.marks'),
        disabled: !this.hasMarks(),
      },
    ];
  }

  private buildAccelerationEnabled(): boolean {
    const settings = this.settings();
    return !!settings && this.video() && supportsHardware(settings.videoCodec);
  }

  private buildAccelerationOptions(): AccelerationOption[] {
    const settings = this.settings();
    const hardware = this.encoder.hardware();
    if (!settings) {
      return [];
    }
    const codec = settings.videoCodec;
    const resolved = hardwareFor(hardware, resolveAuto(hardware, codec));
    const auto = this.language.translate('encoder.export.accel.auto');
    const unavailable = this.language.translate('encoder.export.accel.unavailable');
    const options: AccelerationOption[] = [
      { value: 'auto', label: resolved ? `${auto} · ${resolved.label}` : auto, disabled: false },
    ];
    for (const id of HARDWARE_ORDER) {
      const label = hardwareFor(hardware, id)?.label ?? id;
      const usable = canEncodeWith(hardware, codec, id);
      options.push({
        value: id,
        label: usable ? label : `${label} (${unavailable})`,
        disabled: !usable,
      });
    }
    return options;
  }

  private syncSettings(): void {
    const projectId = this.projectId();
    untracked(this.resetSettings.bind(this, projectId));
  }

  private resetSettings(projectId: number | null): void {
    void this.encoder.loadHardware();
    const timeline = projectId === null ? null : this.encoder.timelineOf(projectId);
    if (projectId === null || !timeline) {
      this.settings.set(null);
      return;
    }
    const name = slug(this.projects.projectById(projectId)?.name ?? 'export') || 'export';
    this.settings.set(exportDefaults(timeline, this.encoder.viewOf(projectId), name));
  }
}
