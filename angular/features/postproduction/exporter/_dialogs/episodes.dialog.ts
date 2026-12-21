import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { signal, untracked } from '@angular/core';
import { Icon } from '@components/icon';
import { LazyList, LazySentinel } from '@components/lazy-list';
import { Picker, PickerOption } from '@components/picker';
import { SegmentOption, Segments } from '@components/segments';
import { ExporterEpisode, ExporterEpisodeBasis } from '@services/models/exporter.models';
import { ExporterEpisodeMode, ExporterEpisodePlan } from '@services/models/exporter.models';
import { ExporterEpisodeSummary, ExporterUnit } from '@services/models/exporter.models';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { fieldValue } from '@shared/utils/dom';

import { ExporterNumberField } from '../_components/number-field.component';
import { ExporterDialogsService } from '../exporter.dialogs.service';
import { breaksFromEpisodes, breaksOf } from '../exporter.episodes.rules';
import { chapterSpan, chapterTotal } from '../exporter.episodes.rules';
import { DEFAULT_EPISODE_PLAN, draftEpisodes } from '../exporter.episodes.rules';
import { EPISODE_SIZE_LIMITS } from '../exporter.episodes.rules';
import { episodeCode } from '../exporter.episodes.rules';
import { groupsFromBreaks, lostEpisodes, splitUnits } from '../exporter.episodes.rules';
import { ExporterEpisodeEntry } from '../exporter.models';
import { ExporterService } from '../exporter.service';

const MODES: ExporterEpisodeMode[] = ['single', 'auto', 'manual'];
const BASES: ExporterEpisodeBasis[] = ['chapter', 'unit'];

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-episodes-dialog',
  host: { 'data-testid': 'exporter-episodes-dialog' },
  imports: [Icon, CoreModule, ExporterNumberField, LazySentinel, Picker, Segments],
  templateUrl: './episodes.dialog.html',
})
export class ExporterEpisodesDialog {
  private readonly exporter = inject(ExporterService);
  private readonly dialogs = inject(ExporterDialogsService);
  private readonly language = inject(LanguageService);

  readonly mode = signal<ExporterEpisodeMode>('single');
  readonly basis = signal<ExporterEpisodeBasis>('chapter');
  readonly size = signal(EPISODE_SIZE_LIMITS.initial);
  readonly template = signal('');
  readonly breaks = signal<ReadonlySet<string>>(new Set());
  readonly saving = signal(false);
  readonly projectId = computed(this.buildProjectId.bind(this));
  readonly units = computed(this.buildUnits.bind(this));
  readonly current = computed(this.buildCurrent.bind(this));
  readonly groups = computed(this.buildGroups.bind(this));
  readonly drafts = computed(this.buildDrafts.bind(this));
  readonly entries = new LazyList(this.buildEntries.bind(this), { key: this.projectId });
  readonly lost = computed(this.buildLost.bind(this));
  readonly chapters = computed(this.buildChapters.bind(this));
  readonly modeOptions = computed(this.buildModeOptions.bind(this));
  readonly basisOptions = computed(this.buildBasisOptions.bind(this));
  readonly sizeUnit = computed(this.buildSizeUnit.bind(this));
  readonly limits = EPISODE_SIZE_LIMITS;
  readonly code = episodeCode;

  constructor() {
    effect(this.syncOpen.bind(this));
  }

  close(): void {
    this.dialogs.close();
  }

  setBasis(value: string): void {
    this.basis.set(value as ExporterEpisodeBasis);
  }

  setMode(value: string): void {
    const mode = value as ExporterEpisodeMode;
    if (mode === 'manual' && this.mode() !== 'manual') {
      const seed = this.mode() === 'auto' ? this.groups() : this.autoGroups();
      this.breaks.set(breaksOf(seed));
    }
    this.mode.set(mode);
  }

  setTemplate(event: Event): void {
    this.template.set(fieldValue(event));
  }

  async submit(): Promise<void> {
    const projectId = this.projectId();
    if (projectId === null || this.saving()) {
      return;
    }
    this.saving.set(true);
    try {
      if (await this.exporter.saveEpisodes(projectId, this.plan(), this.drafts())) {
        this.close();
      }
    } finally {
      this.saving.set(false);
    }
  }

  toggleBreak(unitId: string): void {
    const next = new Set(this.breaks());
    if (!next.delete(unitId)) {
      next.add(unitId);
    }
    this.breaks.set(next);
  }

  private autoGroups(): ExporterUnit[][] {
    return splitUnits(this.units(), this.basis(), this.size());
  }

  private buildBasisOptions(): PickerOption[] {
    return BASES.map(this.basisOptionOf.bind(this));
  }

  private basisOptionOf(basis: ExporterEpisodeBasis): PickerOption {
    return { value: basis, label: this.language.translate(`exporter.episodes.basisBy.${basis}`) };
  }

  private buildChapters(): number {
    return chapterTotal(this.units());
  }

  private buildCurrent(): ExporterEpisodeSummary[] {
    const projectId = this.projectId();
    return projectId === null ? [] : (this.exporter.episodeBookOf(projectId)?.episodes ?? []);
  }

  private buildDrafts(): ExporterEpisode[] {
    return draftEpisodes(this.groups(), this.titleTemplate(), this.current());
  }

  private buildEntries(): ExporterEpisodeEntry[] {
    const entries: ExporterEpisodeEntry[] = [];
    const drafts = this.drafts();
    const manual = this.mode() === 'manual';
    this.groups().forEach(this.pushGroup.bind(this, entries, drafts, manual));
    return entries;
  }

  private pushGroup(
    entries: ExporterEpisodeEntry[],
    drafts: ExporterEpisode[],
    manual: boolean,
    units: ExporterUnit[],
    index: number,
  ): void {
    const draft = drafts[index];
    entries.push({
      kind: 'episode',
      key: `e:${draft.no}`,
      no: draft.no,
      title: draft.title,
      span: chapterSpan(units),
      chapters: chapterTotal(units),
      units: units.length,
      kept: draft.id !== '',
    });
    for (const unit of manual ? units : []) {
      entries.push({ kind: 'unit', key: `u:${unit.id}`, unit, first: unit === units[0] });
    }
  }

  private buildGroups(): ExporterUnit[][] {
    switch (this.mode()) {
      case 'auto':
        return this.autoGroups();
      case 'manual':
        return groupsFromBreaks(this.units(), this.breaks());
      default:
        return [];
    }
  }

  private buildLost(): number {
    return lostEpisodes(this.current(), this.drafts());
  }

  private buildModeOptions(): SegmentOption[] {
    return MODES.map(this.modeOptionOf.bind(this));
  }

  private modeOptionOf(mode: ExporterEpisodeMode): SegmentOption {
    return { value: mode, label: this.language.translate(`exporter.episodes.mode.${mode}`) };
  }

  private buildProjectId(): number | null {
    return this.dialogs.projectIdOf('episodes');
  }

  private buildSizeUnit(): string {
    return this.language.translate(`exporter.episodes.sizeUnit.${this.basis()}`);
  }

  private buildUnits(): ExporterUnit[] {
    const projectId = this.projectId();
    return projectId === null ? [] : this.exporter.unitsOf(projectId);
  }

  private plan(): ExporterEpisodePlan {
    return {
      mode: this.mode(),
      basis: this.basis(),
      size: this.size(),
      title: this.titleTemplate(),
    };
  }

  private titleTemplate(): string {
    return this.template().trim() || this.language.translate('exporter.episodes.titleTemplate');
  }

  private syncOpen(): void {
    const projectId = this.projectId();
    untracked(this.openFor.bind(this, projectId));
  }

  private openFor(projectId: number | null): void {
    if (projectId === null) {
      return;
    }
    const book = this.exporter.episodeBookOf(projectId);
    const plan = book?.plan ?? DEFAULT_EPISODE_PLAN;
    this.mode.set(plan.mode);
    this.basis.set(plan.basis);
    this.size.set(plan.size || EPISODE_SIZE_LIMITS.initial);
    this.template.set(plan.title || this.language.translate('exporter.episodes.titleTemplate'));
    this.breaks.set(breaksFromEpisodes(book?.episodes ?? []));
    void this.exporter.loadUnits(projectId);
  }
}
