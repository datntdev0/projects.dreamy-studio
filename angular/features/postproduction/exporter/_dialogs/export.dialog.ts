import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { signal } from '@angular/core';
import { untracked } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { ExporterAcceleration, ExporterAudioCodec } from '@services/models/exporter.models';
import { ExporterContainer, ExportSettings } from '@services/models/exporter.models';
import { ExporterHardware } from '@services/models/exporter.models';
import {
  ExporterRange,
  ExporterRateMode,
  ExporterTimeline,
} from '@services/models/exporter.models';
import { ExporterVideoCodec } from '@services/models/exporter.models';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { fieldChecked, fieldValue } from '@shared/utils/dom';
import { formatBytes } from '@shared/utils/format';

import { ExporterDialogsService } from '../exporter.dialogs.service';
import { ExporterMonitorFrame, ExporterOption } from '../exporter.models';
import { monitorFrame, shortTime, timecode } from '../exporter.rules';
import { ExporterService } from '../exporter.service';
import { AUDIO_BITRATES, AUDIO_CODECS, CONTAINERS, estimateBytes } from '../exporter.settings';
import { canEncodeWith, hardwareFor, motionShare } from '../exporter.settings';
import { normalizeAcceleration, resolveAuto, supportsHardware } from '../exporter.settings';
import { EXPORT_PRESETS } from '../exporter.settings';
import { containerPatch, exportDefaults, extensionOf } from '../exporter.settings';
import { FRAME_RATES, hasVideo } from '../exporter.settings';
import { isAudioContainer, rangeSettings } from '../exporter.settings';
import { LOUDNESS_TARGETS } from '../exporter.settings';
import { parseResolution, rangeDuration, RESOLUTIONS, settingsSummary } from '../exporter.settings';
import { VIDEO_CODECS, withPreset } from '../exporter.settings';

type ExportAction = (projectId: number, settings: ExportSettings) => Promise<void>;

const POSTER_RATIO = 0.3;
const HARDWARE_ORDER: ExporterHardware['id'][] = ['cpu', 'nvenc', 'qsv', 'amf'];

function slug(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function pickerOptionOf(option: ExporterOption<string | number>): PickerOption {
  return { value: String(option.value), label: option.label };
}

function pickerOptionsOf(options: ExporterOption<string | number>[]): PickerOption[] {
  return options.map(pickerOptionOf);
}

function unitOptionOf(unit: string, value: number): PickerOption {
  return { value: String(value), label: `${value} ${unit}` };
}

function unitOptionsOf(values: number[], unit: string): PickerOption[] {
  return values.map(unitOptionOf.bind(null, unit));
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-export-dialog',
  host: { 'data-testid': 'exporter-export-dialog' },
  imports: [Icon, CoreModule, Picker],
  templateUrl: './export.dialog.html',
})
export class ExportDialog {
  private readonly exporter = inject(ExporterService);
  private readonly dialogs = inject(ExporterDialogsService);
  private readonly projects = inject(ProjectContextService);
  private readonly language = inject(LanguageService);

  readonly projectId = computed(this.buildProjectId.bind(this));
  readonly timeline = computed(this.buildTimeline.bind(this));
  readonly settings = signal<ExportSettings | null>(null);
  readonly video = computed(this.buildVideo.bind(this));
  readonly audioOnly = computed(this.buildAudioOnly.bind(this));
  readonly duration = computed(this.buildDuration.bind(this));
  readonly durationText = computed(this.buildDurationText.bind(this));
  readonly estimate = computed(this.buildEstimate.bind(this));
  readonly summary = computed(this.buildSummary.bind(this));
  readonly poster = computed(this.buildPoster.bind(this));
  readonly rangeText = computed(this.buildRangeText.bind(this));
  readonly rateOptions = computed(this.buildRateOptions.bind(this));
  readonly rangeOptions = computed(this.buildRangeOptions.bind(this));
  readonly accelerationOptions = computed(this.buildAccelerationOptions.bind(this));
  readonly accelerationEnabled = computed(this.buildAccelerationEnabled.bind(this));
  readonly presets = EXPORT_PRESETS;
  readonly containerOptions = pickerOptionsOf(CONTAINERS);
  readonly videoCodecOptions = pickerOptionsOf(VIDEO_CODECS);
  readonly audioCodecOptions = pickerOptionsOf(AUDIO_CODECS);
  readonly resolutionOptions = pickerOptionsOf(RESOLUTIONS);
  readonly frameRateOptions = pickerOptionsOf(FRAME_RATES);
  readonly audioBitrateOptions = unitOptionsOf(AUDIO_BITRATES, 'kbps');
  readonly loudnessOptions = unitOptionsOf(LOUDNESS_TARGETS, 'LUFS');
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

  setContainer(value: string): void {
    this.patch(containerPatch(this.current(), value as ExporterContainer));
  }

  setVideoCodec(value: string): void {
    this.patch({ videoCodec: value as ExporterVideoCodec });
  }

  setAcceleration(value: string): void {
    this.patch({ acceleration: value as ExporterAcceleration });
  }

  setResolution(value: string): void {
    this.patch(parseResolution(value));
  }

  setFps(value: string): void {
    this.patch({ fps: Number(value) });
  }

  setRateMode(value: string): void {
    this.patch({ rateMode: value as ExporterRateMode });
  }

  setNumber(field: 'crf' | 'bitrateKbps' | 'audioKbps' | 'loudness', input: Event | string): void {
    this.patch({ [field]: Number(typeof input === 'string' ? input : fieldValue(input)) });
  }

  setAudioCodec(value: string): void {
    this.patch({ audioCodec: value as ExporterAudioCodec });
  }

  setRange(value: string): void {
    const projectId = this.projectId();
    const timeline = this.timeline();
    if (projectId !== null && timeline) {
      const view = this.exporter.viewOf(projectId);
      this.patch(rangeSettings(timeline, view, value as ExporterRange));
    }
  }

  setSidecar(event: Event): void {
    this.patch({ sidecarSubtitles: fieldChecked(event) });
  }

  resolutionOf(settings: ExportSettings): string {
    return `${settings.width}x${settings.height}`;
  }

  submit(): void {
    this.dispatch(this.exporter.render.bind(this.exporter));
  }

  exportPremiere(): void {
    this.dispatch(this.exporter.exportPremiere.bind(this.exporter));
  }

  private dispatch(action: ExportAction): void {
    const projectId = this.projectId();
    const settings = this.settings();
    if (projectId === null || !settings || !settings.fileName.trim()) {
      return;
    }
    void action(projectId, { ...settings, fileName: settings.fileName.trim() });
    this.close();
  }

  private current(): ExportSettings {
    return this.settings() as ExportSettings;
  }

  private patch(patch: Partial<ExportSettings>): void {
    this.patchWith({ ...this.current(), ...patch });
  }

  private patchWith(settings: ExportSettings): void {
    this.settings.set(normalizeAcceleration(settings, this.exporter.hardware()));
  }

  private buildProjectId(): number | null {
    return this.dialogs.projectIdOf('export');
  }

  private buildTimeline(): ExporterTimeline | null {
    const projectId = this.projectId();
    return projectId === null ? null : this.exporter.timelineOf(projectId);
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

  private buildDurationText(): string {
    return shortTime(this.duration());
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

  private buildPoster(): ExporterMonitorFrame | null {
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
      return this.durationText();
    }
    return `${timecode(settings.rangeInMs, fps)} → ${timecode(settings.rangeOutMs, fps)}`;
  }

  private buildRateOptions(): PickerOption[] {
    return [
      { value: 'crf', label: this.language.translate('exporter.export.rate.crf') },
      { value: 'vbr', label: this.language.translate('exporter.export.rate.vbr') },
    ];
  }

  private buildRangeOptions(): PickerOption[] {
    return [
      { value: 'all', label: this.language.translate('exporter.export.range.all') },
      { value: 'marks', label: this.language.translate('exporter.export.range.marks') },
    ];
  }

  private buildAccelerationEnabled(): boolean {
    const settings = this.settings();
    return !!settings && this.video() && supportsHardware(settings.videoCodec);
  }

  private buildAccelerationOptions(): PickerOption[] {
    const settings = this.settings();
    const hardware = this.exporter.hardware();
    if (!settings) {
      return [];
    }
    const codec = settings.videoCodec;
    const resolved = hardwareFor(hardware, resolveAuto(hardware, codec));
    const auto = this.language.translate('exporter.export.accel.auto');
    const unavailable = this.language.translate('exporter.export.accel.unavailable');
    const options: PickerOption[] = [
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
    void this.exporter.loadHardware();
    const timeline = projectId === null ? null : this.exporter.timelineOf(projectId);
    if (projectId === null || !timeline) {
      this.settings.set(null);
      return;
    }
    const name = slug(this.projects.projectById(projectId)?.name ?? 'export') || 'export';
    this.settings.set(exportDefaults(timeline, this.exporter.viewOf(projectId), name));
  }
}
