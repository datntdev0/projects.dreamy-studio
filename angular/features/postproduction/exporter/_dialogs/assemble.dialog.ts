import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { signal, untracked } from '@angular/core';
import { Icon } from '@components/icon';
import { PickerOption } from '@components/picker';
import { ExporterAssembleSegment, ExporterEpisode } from '@services/models/exporter.models';
import { ExporterEpisodeBasis, ExporterEpisodeMode } from '@services/models/exporter.models';
import { ExporterEpisodePlan, ExporterEpisodeSummary } from '@services/models/exporter.models';
import { ExporterMedia, ExporterUnit, MAIN_EPISODE_ID } from '@services/models/exporter.models';
import { ExporterEpisodeAssembly } from '@services/postproduction-exporter-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';

import { ExporterAssembleStructure } from '../_components/assemble-structure.component';
import { ExporterAssembleUnits } from '../_components/assemble-units.component';
import { ExporterDialogsService } from '../exporter.dialogs.service';
import { breaksFromEpisodes, breaksOf, chapterSpan } from '../exporter.episodes.rules';
import { chapterTotal, DEFAULT_EPISODE_PLAN } from '../exporter.episodes.rules';
import { draftEpisodes, EPISODE_SIZE_LIMITS, episodeCode } from '../exporter.episodes.rules';
import { groupsFromBreaks, isSplit, lostEpisodes, splitUnits } from '../exporter.episodes.rules';
import { ExporterAssembleRow, ExporterAssembleTarget } from '../exporter.models';
import { ExporterPlanEpisode } from '../exporter.models';
import { defaultNarration, narrationOf, shortTime, storybookOf } from '../exporter.rules';
import { ExporterService } from '../exporter.service';

interface AssembleTotals {
  episodes: number;
  chapters: number;
  assembled: number;
  duration: string;
}

interface AssembleTargetOption {
  value: ExporterAssembleTarget;
  label: string;
  hint: string;
  count: number;
}

const NO_NARRATION = '';
const TARGETS: ExporterAssembleTarget[] = ['current', 'missing', 'all'];

function hasEpisodeId(id: string | undefined, episode: ExporterEpisodeSummary): boolean {
  return episode.id === id;
}

function hasMediaId(id: string, media: ExporterMedia): boolean {
  return media.id === id;
}

function isFilled(row: ExporterAssembleRow): boolean {
  return row.durationMs > 0;
}

function isIncluded(row: ExporterAssembleRow): boolean {
  return row.selected && row.durationMs > 0;
}

function segmentOf(row: ExporterAssembleRow): ExporterAssembleSegment {
  return { unitId: row.unit.id, narrationMediaId: row.narrationId || null };
}

function sumDuration(total: number, row: ExporterAssembleRow): number {
  return total + (isIncluded(row) ? row.durationMs : 0);
}

function sameUnitIds(left: string[], right: string[]): boolean {
  return left.join('|') === right.join('|');
}

function isAssembledSummary(episode: ExporterEpisodeSummary): boolean {
  return episode.assembled;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-assemble-dialog',
  host: { 'data-testid': 'exporter-assemble-dialog' },
  imports: [Icon, CoreModule, ExporterAssembleStructure, ExporterAssembleUnits],
  templateUrl: './assemble.dialog.html',
})
export class ExporterAssembleDialog {
  private readonly exporter = inject(ExporterService);
  private readonly dialogs = inject(ExporterDialogsService);
  private readonly language = inject(LanguageService);
  private readonly excluded = signal<ReadonlySet<string>>(new Set());
  private readonly narrationChoices = signal<Record<string, string | null>>({});

  readonly mode = signal<ExporterEpisodeMode>('single');
  readonly basis = signal<ExporterEpisodeBasis>('chapter');
  readonly size = signal(EPISODE_SIZE_LIMITS.initial);
  readonly template = signal('');
  readonly breaks = signal<ReadonlySet<string>>(new Set());
  readonly focus = signal(0);
  readonly target = signal<ExporterAssembleTarget>('current');
  readonly saving = signal(false);
  readonly projectId = computed(this.buildProjectId.bind(this));
  readonly units = computed(this.buildUnits.bind(this));
  readonly current = computed(this.buildCurrent.bind(this));
  readonly narrations = computed(this.buildNarrations.bind(this));
  readonly narrationOptions = computed(this.buildNarrationOptions.bind(this));
  readonly rows = computed(this.buildRows.bind(this));
  readonly groups = computed(this.buildGroups.bind(this));
  readonly drafts = computed(this.buildDrafts.bind(this));
  readonly plan = computed(this.buildPlan.bind(this));
  readonly focused = computed(this.buildFocused.bind(this));
  readonly focusedRows = computed(this.buildFocusedRows.bind(this));
  readonly changed = computed(this.buildChanged.bind(this));
  readonly lost = computed(this.buildLost.bind(this));
  readonly targets = computed(this.buildTargets.bind(this));
  readonly targetOptions = computed(this.buildTargetOptions.bind(this));
  readonly replaced = computed(this.buildReplaced.bind(this));
  readonly totals = computed(this.buildTotals.bind(this));
  readonly submitLabel = computed(this.buildSubmitLabel.bind(this));
  readonly canSubmit = computed(this.buildCanSubmit.bind(this));
  readonly loading = this.exporter.loading;
  readonly shortTime = shortTime;
  readonly code = episodeCode;

  constructor() {
    effect(this.syncOpen.bind(this));
  }

  close(): void {
    this.dialogs.close();
  }

  pickNarration(change: { unitId: string; mediaId: string }): void {
    this.narrationChoices.set({
      ...this.narrationChoices(),
      [change.unitId]: change.mediaId || null,
    });
  }

  setMode(mode: ExporterEpisodeMode): void {
    if (mode === 'manual' && this.mode() !== 'manual') {
      this.breaks.set(breaksOf(this.mode() === 'auto' ? this.groups() : this.autoGroups()));
    }
    this.mode.set(mode);
    this.focus.set(0);
  }

  setSize(size: number): void {
    this.size.set(size);
    this.focus.set(0);
  }

  setBasis(basis: ExporterEpisodeBasis): void {
    this.basis.set(basis);
    this.focus.set(0);
  }

  async submit(assemble: boolean): Promise<void> {
    const projectId = this.projectId();
    if (projectId === null || this.saving()) {
      return;
    }
    this.saving.set(true);
    try {
      const episodes = await this.savedEpisodes(projectId);
      if (episodes && assemble) {
        const focusId = episodes[this.focus()]?.id ?? MAIN_EPISODE_ID;
        await this.exporter.assembleEpisodes(projectId, this.jobsFor(episodes), focusId);
      }
      if (episodes) {
        this.close();
      }
    } finally {
      this.saving.set(false);
    }
  }

  toggleAll(): void {
    const rows = this.focusedRows().filter(isFilled);
    const allOn = rows.length > 0 && rows.every(isIncluded);
    const next = new Set(this.excluded());
    for (const row of rows) {
      if (allOn) {
        next.add(row.unit.id);
      } else {
        next.delete(row.unit.id);
      }
    }
    this.excluded.set(next);
  }

  toggleBreak(unitId: string): void {
    const next = new Set(this.breaks());
    if (!next.delete(unitId)) {
      next.add(unitId);
    }
    this.breaks.set(next);
  }

  toggleUnit(unitId: string): void {
    const next = new Set(this.excluded());
    if (!next.delete(unitId)) {
      next.add(unitId);
    }
    this.excluded.set(next);
  }

  private autoGroups(): ExporterUnit[][] {
    return splitUnits(this.units(), this.basis(), this.size());
  }

  private episodePlan(): ExporterEpisodePlan {
    return {
      mode: this.mode(),
      basis: this.basis(),
      size: this.size(),
      title: this.titleTemplate(),
    };
  }

  private jobsFor(episodes: ExporterEpisodeSummary[]): ExporterEpisodeAssembly[] {
    const jobs: ExporterEpisodeAssembly[] = [];
    const plan = this.plan();
    for (const index of this.targets()) {
      const segments = this.rowsOf(plan[index]?.units ?? [])
        .filter(isIncluded)
        .map(segmentOf);
      const episode = episodes[index];
      if (episode && segments.length > 0) {
        jobs.push({ episodeId: episode.id, request: { segments } });
      }
    }
    return jobs;
  }

  private async savedEpisodes(projectId: number): Promise<ExporterEpisodeSummary[] | null> {
    if (!this.changed()) {
      return this.current();
    }
    const saved = await this.exporter.saveEpisodes(projectId, this.episodePlan(), this.drafts());
    return saved ? (this.exporter.episodeBookOf(projectId)?.episodes ?? []) : null;
  }

  private rowsOf(units: ExporterUnit[]): ExporterAssembleRow[] {
    const byId = this.rows();
    const rows: ExporterAssembleRow[] = [];
    units.forEach(this.pushRow.bind(this, byId, rows));
    return rows;
  }

  private pushRow(
    byId: Map<string, ExporterAssembleRow>,
    rows: ExporterAssembleRow[],
    unit: ExporterUnit,
    index: number,
  ): void {
    const row = byId.get(unit.id);
    if (row) {
      rows.push({ ...row, first: index === 0 });
    }
  }

  private titleTemplate(): string {
    return this.template().trim() || this.language.translate('exporter.episodes.titleTemplate');
  }

  private buildCanSubmit(): boolean {
    if (this.saving() || this.loading() || this.units().length === 0) {
      return false;
    }
    return this.mode() === 'single' || this.drafts().length > 0;
  }

  private buildChanged(): boolean {
    const book = this.current();
    const projectId = this.projectId();
    const stored = projectId === null ? null : this.exporter.episodeBookOf(projectId)?.plan;
    const storedMode = stored?.mode ?? 'single';
    if (this.mode() === 'single') {
      return storedMode !== 'single';
    }
    const drafts = this.drafts();
    const sameEpisodes =
      book.length === drafts.length &&
      drafts.every(this.matchesStored.bind(this, book)) &&
      stored?.title === this.titleTemplate();
    return storedMode !== this.mode() || !sameEpisodes;
  }

  private matchesStored(
    book: ExporterEpisodeSummary[],
    draft: ExporterEpisode,
    index: number,
  ): boolean {
    const stored = book[index];
    return !!stored && sameUnitIds(stored.unitIds, draft.unitIds) && stored.title === draft.title;
  }

  private buildCurrent(): ExporterEpisodeSummary[] {
    const projectId = this.projectId();
    return projectId === null ? [] : (this.exporter.episodeBookOf(projectId)?.episodes ?? []);
  }

  private buildDrafts(): ExporterEpisode[] {
    if (this.mode() === 'single') {
      return [];
    }
    return draftEpisodes(this.groups(), this.titleTemplate(), this.current());
  }

  private buildFocused(): ExporterPlanEpisode | null {
    const plan = this.plan();
    return plan[Math.min(this.focus(), plan.length - 1)] ?? null;
  }

  private buildFocusedRows(): ExporterAssembleRow[] {
    return this.rowsOf(this.focused()?.units ?? []);
  }

  private buildGroups(): ExporterUnit[][] {
    switch (this.mode()) {
      case 'auto':
        return this.autoGroups();
      case 'manual':
        return groupsFromBreaks(this.units(), this.breaks());
      default:
        return this.units().length > 0 ? [this.units()] : [];
    }
  }

  private buildLost(): number {
    const current = this.current();
    if (this.mode() !== 'single') {
      return lostEpisodes(current, this.drafts());
    }
    const projectId = this.projectId();
    const split = projectId !== null && isSplit(this.exporter.episodeBookOf(projectId)?.plan);
    return split ? current.filter(isAssembledSummary).length : 0;
  }

  private buildNarrationOptions(): PickerOption[] {
    const none = this.language.translate('exporter.assemble.noNarration');
    const options: PickerOption[] = [{ value: NO_NARRATION, label: none }];
    for (const media of this.narrations()) {
      options.push({ value: media.id, label: media.name, meta: shortTime(media.durationMs) });
    }
    return options;
  }

  private buildNarrations(): ExporterMedia[] {
    const projectId = this.projectId();
    return projectId === null ? [] : narrationOf(this.exporter.catalogOf(projectId));
  }

  private buildPlan(): ExporterPlanEpisode[] {
    return this.groups().map(this.planEpisodeOf.bind(this));
  }

  private planEpisodeOf(units: ExporterUnit[], index: number): ExporterPlanEpisode {
    const single = this.mode() === 'single';
    const draft = this.drafts()[index];
    const id = single ? MAIN_EPISODE_ID : (draft?.id ?? '');
    const stored = id ? this.current().find(hasEpisodeId.bind(null, id)) : undefined;
    const rows = this.rowsOf(units);
    return {
      key: `${index}:${units[0]?.id ?? ''}`,
      id,
      no: index + 1,
      title: single ? this.language.translate('exporter.episodes.whole') : (draft?.title ?? ''),
      units,
      span: chapterSpan(units),
      chapters: chapterTotal(units),
      durationMs: rows.reduce(sumDuration, 0),
      ready: rows.filter(isIncluded).length,
      assembled: stored?.assembled ?? false,
    };
  }

  private buildProjectId(): number | null {
    return this.dialogs.projectIdOf('assemble');
  }

  private buildReplaced(): number {
    return this.targets().filter(this.isAssembledAt.bind(this)).length;
  }

  private isAssembledAt(index: number): boolean {
    return this.plan()[index]?.assembled ?? false;
  }

  private buildRows(): Map<string, ExporterAssembleRow> {
    const rows = new Map<string, ExporterAssembleRow>();
    for (const unit of this.units()) {
      rows.set(unit.id, this.rowOf(unit));
    }
    return rows;
  }

  private rowOf(unit: ExporterUnit): ExporterAssembleRow {
    const projectId = this.projectId();
    const catalog = projectId === null ? [] : this.exporter.catalogOf(projectId);
    const choice = this.narrationChoices()[unit.id];
    const narrationId =
      (choice === undefined ? defaultNarration(unit, this.narrations()) : choice) ?? NO_NARRATION;
    const narration = this.narrations().find(hasMediaId.bind(null, narrationId));
    const story = storybookOf(unit, catalog)?.durationMs ?? 0;
    return {
      unit,
      narrationId,
      selected: !this.excluded().has(unit.id),
      durationMs: Math.max(story, narration?.durationMs ?? 0),
      first: false,
    };
  }

  private buildSubmitLabel(): string {
    const targets = this.targets();
    if (targets.length === 1) {
      const episode = this.plan()[targets[0]];
      const label = this.mode() === 'single' ? '' : episodeCode(episode?.no ?? 1);
      return this.language.translate('exporter.assemble.submitOne', { code: label }).trim();
    }
    return this.language.translate('exporter.assemble.submitMany', { count: targets.length });
  }

  private buildTargetOptions(): AssembleTargetOption[] {
    return TARGETS.map(this.targetOptionOf.bind(this));
  }

  private targetOptionOf(value: ExporterAssembleTarget): AssembleTargetOption {
    const count = this.indicesFor(value).length;
    const focused = this.focused();
    const code = focused && this.mode() !== 'single' ? episodeCode(focused.no) : '';
    return {
      value,
      count,
      label: this.language.translate(`exporter.assemble.target.${value}`),
      hint: this.language.translate(`exporter.assemble.targetHint.${value}`, {
        count,
        code,
        title: focused?.title ?? '',
      }),
    };
  }

  private buildTargets(): number[] {
    return this.indicesFor(this.target());
  }

  private indicesFor(target: ExporterAssembleTarget): number[] {
    const plan = this.plan();
    const focused = this.focused();
    const indices: number[] = [];
    for (let index = 0; index < plan.length; index++) {
      const episode = plan[index];
      const wanted =
        target === 'all' ||
        (target === 'missing' && !episode.assembled) ||
        (target === 'current' && episode === focused);
      if (wanted && episode.ready > 0) {
        indices.push(index);
      }
    }
    return indices;
  }

  private buildTotals(): AssembleTotals {
    const plan = this.plan();
    let assembled = 0;
    let duration = 0;
    for (const episode of plan) {
      assembled += episode.assembled ? 1 : 0;
      duration += episode.durationMs;
    }
    return {
      episodes: plan.length,
      chapters: chapterTotal(this.units()),
      assembled,
      duration: shortTime(duration),
    };
  }

  private buildUnits(): ExporterUnit[] {
    const projectId = this.projectId();
    return projectId === null ? [] : this.exporter.unitsOf(projectId);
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
    const activeId = this.exporter.activeEpisodeOf(projectId)?.id;
    const focus = book?.episodes.findIndex(hasEpisodeId.bind(null, activeId)) ?? 0;
    this.mode.set(plan.mode);
    this.basis.set(plan.basis);
    this.size.set(plan.size || EPISODE_SIZE_LIMITS.initial);
    this.template.set(plan.title || this.language.translate('exporter.episodes.titleTemplate'));
    this.breaks.set(breaksFromEpisodes(book?.episodes ?? []));
    this.focus.set(Math.max(0, focus));
    this.target.set('current');
    this.excluded.set(new Set());
    this.narrationChoices.set({});
    void this.exporter.loadAssembleOptions(projectId);
  }
}
