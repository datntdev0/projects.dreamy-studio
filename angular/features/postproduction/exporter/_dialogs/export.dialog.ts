import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { signal } from '@angular/core';
import { untracked } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { SegmentOption, Segments } from '@components/segments';
import { ExporterAcceleration, ExporterEpisodeSummary } from '@services/models/exporter.models';
import { ExporterFormat, ExporterHardware, ExporterRange } from '@services/models/exporter.models';
import { ExporterTimeline, ExportSettings } from '@services/models/exporter.models';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { fieldChecked, fieldValue } from '@shared/utils/dom';
import { formatBytes } from '@shared/utils/format';

import { ExporterDialogsService } from '../exporter.dialogs.service';
import { EPISODE_NO_TOKEN, episodeCode } from '../exporter.episodes.rules';
import { episodeFileName, isSplit } from '../exporter.episodes.rules';
import { ExporterEpisodeScope, ExporterMonitorFrame } from '../exporter.models';
import { monitorFrame, shortTime, timecode } from '../exporter.rules';
import { ExporterService } from '../exporter.service';
import { canEncodeWith, estimateBytes, EXPORT_FORMATS } from '../exporter.settings';
import { exportDefaults, formatOption, FRAME_RATES, hardwareFor } from '../exporter.settings';
import { motionShare, normalizeAcceleration, outputName } from '../exporter.settings';
import { parseResolution, pickerOptionsOf, rangeDuration } from '../exporter.settings';
import { rangeSettings, RESOLUTIONS, resolveAuto, withFormat } from '../exporter.settings';

interface ExportFile {
  key: string;
  name: string;
  durationMs: number;
  bytes: number;
}

type ExportAction = (projectId: number, settings: ExportSettings) => Promise<void>;

const POSTER_RATIO = 0.3;
const HARDWARE_ORDER: ExporterHardware['id'][] = ['cpu', 'nvenc', 'qsv', 'amf'];
const SINGLE_FILE_KEY = 'single';

function slug(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function addBytes(total: number, file: ExportFile): number {
  return total + file.bytes;
}

function addDuration(total: number, episode: ExporterEpisodeSummary): number {
  return total + episode.durationMs;
}

function episodeFileOf(
  settings: ExportSettings,
  motion: number,
  outputs: string[],
  episode: ExporterEpisodeSummary,
  index: number,
): ExportFile {
  return fileOf(settings, motion, episode.id, outputs[index], episode.durationMs);
}

function episodeIdOf(episode: ExporterEpisodeSummary): string {
  return episode.id;
}

function fileNameOf(template: string, total: number, episode: ExporterEpisodeSummary): string {
  return episodeFileName(template, episode, total);
}

function fileOf(
  settings: ExportSettings,
  motion: number,
  key: string,
  name: string,
  durationMs: number,
): ExportFile {
  const bytes = estimateBytes(settings, durationMs, motion);
  return { key, name: outputName(settings, name), durationMs, bytes };
}

function isAssembled(episode: ExporterEpisodeSummary): boolean {
  return episode.assembled;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-export-dialog',
  host: { 'data-testid': 'exporter-export-dialog' },
  imports: [Icon, CoreModule, Picker, Segments],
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
  readonly scope = signal<ExporterEpisodeScope>('current');
  readonly picked = signal<ReadonlySet<string>>(new Set());
  readonly split = computed(this.buildSplit.bind(this));
  readonly episodes = computed(this.buildEpisodes.bind(this));
  readonly readyCount = computed(this.buildReadyCount.bind(this));
  readonly targets = computed(this.buildTargets.bind(this));
  readonly outputs = computed(this.buildOutputs.bind(this));
  readonly multiple = computed(this.buildMultiple.bind(this));
  readonly scopeOptions = computed(this.buildScopeOptions.bind(this));
  readonly formatIcon = computed(this.buildFormatIcon.bind(this));
  readonly duration = computed(this.buildDuration.bind(this));
  readonly durationText = computed(this.buildDurationText.bind(this));
  readonly files = computed(this.buildFiles.bind(this));
  readonly estimate = computed(this.buildEstimate.bind(this));
  readonly poster = computed(this.buildPoster.bind(this));
  readonly posterAspect = computed(this.buildPosterAspect.bind(this));
  readonly posterBadge = computed(this.buildPosterBadge.bind(this));
  readonly rangeText = computed(this.buildRangeText.bind(this));
  readonly rangeOptions = computed(this.buildRangeOptions.bind(this));
  readonly accelerationOptions = computed(this.buildAccelerationOptions.bind(this));
  readonly formats = EXPORT_FORMATS;
  readonly resolutionOptions = pickerOptionsOf(RESOLUTIONS);
  readonly frameRateOptions = pickerOptionsOf(FRAME_RATES);
  readonly code = episodeCode;
  readonly bytes = formatBytes;
  readonly time = shortTime;

  constructor() {
    effect(this.syncSettings.bind(this));
  }

  close(): void {
    this.dialogs.close();
  }

  pickAll(): void {
    this.picked.set(new Set(this.episodes().filter(isAssembled).map(episodeIdOf)));
  }

  pickNone(): void {
    this.picked.set(new Set());
  }

  pickFormat(format: ExporterFormat): void {
    this.patchWith(withFormat(this.current(), format));
  }

  resolutionOf(settings: ExportSettings): string {
    return `${settings.width}x${settings.height}`;
  }

  setAcceleration(value: string): void {
    this.patch({ acceleration: value as ExporterAcceleration });
  }

  setFileName(event: Event): void {
    this.patch({ fileName: fieldValue(event) });
  }

  setFps(value: string): void {
    this.patch({ fps: Number(value) });
  }

  setRange(value: string): void {
    const projectId = this.projectId();
    const timeline = this.timeline();
    if (projectId !== null && timeline) {
      const view = this.exporter.viewOf(projectId);
      this.patch(rangeSettings(timeline, view, value as ExporterRange));
    }
  }

  setResolution(value: string): void {
    this.patch(parseResolution(value));
  }

  setScope(value: string): void {
    this.scope.set(value as ExporterEpisodeScope);
    if (value !== 'current') {
      this.patch({ range: 'all', rangeInMs: 0, rangeOutMs: 0 });
    }
  }

  setSidecar(event: Event): void {
    this.patch({ sidecarSubtitles: fieldChecked(event) });
  }

  submit(): void {
    if (this.split()) {
      this.dispatchEpisodes();
      return;
    }
    this.dispatch(this.exporter.render.bind(this.exporter));
  }

  togglePicked(episodeId: string): void {
    const next = new Set(this.picked());
    if (!next.delete(episodeId)) {
      next.add(episodeId);
    }
    this.picked.set(next);
  }

  private activeEpisode(): ExporterEpisodeSummary | null {
    const projectId = this.projectId();
    return projectId === null ? null : this.exporter.activeEpisodeOf(projectId);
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

  private buildDuration(): number {
    const settings = this.settings();
    const timeline = this.timeline();
    if (this.multiple()) {
      return this.targets().reduce(addDuration, 0);
    }
    return settings && timeline ? rangeDuration(settings, timeline) : 0;
  }

  private buildDurationText(): string {
    return shortTime(this.duration());
  }

  private buildEpisodes(): ExporterEpisodeSummary[] {
    const projectId = this.projectId();
    return projectId === null ? [] : (this.exporter.episodeBookOf(projectId)?.episodes ?? []);
  }

  private buildEstimate(): string {
    return formatBytes(this.files().reduce(addBytes, 0));
  }

  private buildFiles(): ExportFile[] {
    const settings = this.settings();
    const timeline = this.timeline();
    if (!settings || !timeline) {
      return [];
    }
    const motion = motionShare(timeline);
    const outputs = this.outputs();
    if (this.multiple()) {
      return this.targets().map(episodeFileOf.bind(null, settings, motion, outputs));
    }
    const name = this.split() ? (outputs[0] ?? settings.fileName) : settings.fileName.trim();
    return [fileOf(settings, motion, SINGLE_FILE_KEY, name, this.duration())];
  }

  private buildFormatIcon(): string {
    return formatOption(this.settings()?.format ?? 'video').icon;
  }

  private buildMultiple(): boolean {
    return this.split() && this.scope() !== 'current';
  }

  private buildOutputs(): string[] {
    const template = this.settings()?.fileName.trim() ?? '';
    const total = this.episodes().length;
    return this.targets().map(fileNameOf.bind(null, template, total));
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

  private buildPosterAspect(): string {
    const settings = this.settings();
    return settings ? `${settings.width} / ${settings.height}` : '16 / 9';
  }

  private buildPosterBadge(): string {
    const settings = this.settings();
    return settings ? `${settings.width}×${settings.height} · ${settings.fps} fps` : '';
  }

  private buildProjectId(): number | null {
    return this.dialogs.projectIdOf('export');
  }

  private buildRangeOptions(): PickerOption[] {
    return [
      { value: 'all', label: this.language.translate('exporter.export.range.all') },
      { value: 'marks', label: this.language.translate('exporter.export.range.marks') },
    ];
  }

  private buildRangeText(): string {
    const settings = this.settings();
    const fps = this.timeline()?.sequence.fps ?? 24;
    if (!settings || settings.range === 'all') {
      return this.durationText();
    }
    return `${timecode(settings.rangeInMs, fps)} → ${timecode(settings.rangeOutMs, fps)}`;
  }

  private buildReadyCount(): number {
    return this.episodes().filter(isAssembled).length;
  }

  private buildScopeOptions(): SegmentOption[] {
    const active = this.activeEpisode();
    const code = active ? episodeCode(active.no) : '—';
    const count = this.readyCount();
    return [
      {
        value: 'current',
        label: this.language.translate('exporter.export.scope.segment.current', { code }),
        disabled: !active,
      },
      { value: 'pick', label: this.language.translate('exporter.export.scope.segment.pick') },
      {
        value: 'all',
        label: this.language.translate('exporter.export.scope.segment.all', { count }),
        disabled: count === 0,
      },
    ];
  }

  private buildSplit(): boolean {
    const projectId = this.projectId();
    return projectId !== null && isSplit(this.exporter.episodeBookOf(projectId)?.plan);
  }

  private buildTargets(): ExporterEpisodeSummary[] {
    const active = this.activeEpisode();
    const ready = this.episodes().filter(isAssembled);
    switch (this.scope()) {
      case 'all':
        return ready;
      case 'pick':
        return ready.filter(this.isPicked.bind(this));
      default:
        return active ? [active] : [];
    }
  }

  private buildTimeline(): ExporterTimeline | null {
    const projectId = this.projectId();
    return projectId === null ? null : this.exporter.timelineOf(projectId);
  }

  private current(): ExportSettings {
    return this.settings() as ExportSettings;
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

  private dispatchEpisodes(): void {
    const projectId = this.projectId();
    const settings = this.settings();
    const outputs = this.outputs();
    if (projectId === null || !settings || !settings.fileName.trim() || outputs.length === 0) {
      return;
    }
    const list = this.targets().map(this.episodeSettings.bind(this, settings, outputs));
    void this.exporter.renderMany(projectId, list);
    this.close();
  }

  private episodeSettings(
    settings: ExportSettings,
    outputs: string[],
    episode: ExporterEpisodeSummary,
    index: number,
  ): ExportSettings {
    return { ...settings, fileName: outputs[index], episodeId: episode.id };
  }

  private isPicked(episode: ExporterEpisodeSummary): boolean {
    return this.picked().has(episode.id);
  }

  private patch(patch: Partial<ExportSettings>): void {
    this.patchWith({ ...this.current(), ...patch });
  }

  private patchWith(settings: ExportSettings): void {
    this.settings.set(normalizeAcceleration(settings, this.exporter.hardware()));
  }

  private resetSettings(projectId: number | null): void {
    void this.exporter.loadHardware();
    const timeline = projectId === null ? null : this.exporter.timelineOf(projectId);
    if (projectId === null || !timeline) {
      this.settings.set(null);
      return;
    }
    const name = slug(this.projects.projectById(projectId)?.name ?? 'export') || 'export';
    const split = isSplit(this.exporter.episodeBookOf(projectId)?.plan);
    const fileName = split ? `${name}-e${EPISODE_NO_TOKEN}` : name;
    this.scope.set('current');
    this.picked.set(new Set());
    this.settings.set(exportDefaults(timeline, this.exporter.viewOf(projectId), fileName));
  }

  private syncSettings(): void {
    const projectId = this.projectId();
    untracked(this.resetSettings.bind(this, projectId));
  }
}
