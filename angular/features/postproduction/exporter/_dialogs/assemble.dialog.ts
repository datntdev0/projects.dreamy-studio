import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { signal, untracked } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { ExporterAssembleSegment, ExporterMedia } from '@services/models/exporter.models';
import { ExporterUnit } from '@services/models/exporter.models';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';

import { ExporterDialogsService } from '../exporter.dialogs.service';
import { episodeUnits, isSplit } from '../exporter.episodes.rules';
import { ExporterAssembleRow } from '../exporter.models';
import { defaultNarration, narrationOf, shortTime, storybookOf } from '../exporter.rules';
import { ExporterService } from '../exporter.service';

type NarrationChoices = Record<string, string | null>;

const NO_NARRATION = '';

function hasFrames(unit: ExporterUnit): boolean {
  return unit.frames > 0;
}

function hasId(id: string, media: ExporterMedia): boolean {
  return media.id === id;
}

function unitIdOf(unit: ExporterUnit): string {
  return unit.id;
}

function isFilled(row: ExporterAssembleRow): boolean {
  return row.durationMs > 0;
}

function isSelected(row: ExporterAssembleRow): boolean {
  return row.selected;
}

function rowUnitId(row: ExporterAssembleRow): string {
  return row.unit.id;
}

function segmentOf(row: ExporterAssembleRow): ExporterAssembleSegment {
  return { unitId: row.unit.id, narrationMediaId: row.narrationId || null };
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-assemble-dialog',
  host: { 'data-testid': 'exporter-assemble-dialog' },
  imports: [Icon, CoreModule, Picker],
  templateUrl: './assemble.dialog.html',
})
export class ExporterAssembleDialog {
  private readonly exporter = inject(ExporterService);
  private readonly dialogs = inject(ExporterDialogsService);
  private readonly language = inject(LanguageService);
  private readonly selection = signal<ReadonlySet<string> | null>(null);
  private readonly narrationChoices = signal<NarrationChoices>({});

  readonly projectId = computed(this.buildProjectId.bind(this));
  readonly replaces = computed(this.buildReplaces.bind(this));
  readonly scoped = computed(this.buildScoped.bind(this));
  readonly units = computed(this.buildUnits.bind(this));
  readonly narrations = computed(this.buildNarrations.bind(this));
  readonly narrationOptions = computed(this.buildNarrationOptions.bind(this));
  readonly rows = computed(this.buildRows.bind(this));
  readonly selectedRows = computed(this.buildSelectedRows.bind(this));
  readonly allSelected = computed(this.buildAllSelected.bind(this));
  readonly total = computed(this.buildTotal.bind(this));
  readonly canSubmit = computed(this.buildCanSubmit.bind(this));
  readonly loading = this.exporter.loading;
  readonly shortTime = shortTime;

  constructor() {
    effect(this.syncOpen.bind(this));
  }

  close(): void {
    this.dialogs.close();
  }

  pickNarration(unitId: string, mediaId: string): void {
    this.narrationChoices.set({ ...this.narrationChoices(), [unitId]: mediaId || null });
  }

  submit(): void {
    const projectId = this.projectId();
    if (projectId === null || !this.canSubmit()) {
      return;
    }
    void this.exporter.assemble(projectId, { segments: this.selectedRows().map(segmentOf) });
    this.close();
  }

  toggle(unitId: string): void {
    const selected = new Set(this.selectedRows().map(rowUnitId));
    if (!selected.delete(unitId)) {
      selected.add(unitId);
    }
    this.selection.set(selected);
  }

  toggleAll(): void {
    const filled = this.allSelected() ? [] : this.rows().filter(isFilled);
    this.selection.set(new Set(filled.map(rowUnitId)));
  }

  private buildProjectId(): number | null {
    return this.dialogs.projectIdOf('assemble');
  }

  private buildReplaces(): boolean {
    const projectId = this.projectId();
    return projectId !== null && this.exporter.timelineOf(projectId) !== null;
  }

  private buildScoped(): boolean {
    const projectId = this.projectId();
    return projectId !== null && isSplit(this.exporter.episodeBookOf(projectId)?.plan);
  }

  private buildUnits(): ExporterUnit[] {
    const projectId = this.projectId();
    if (projectId === null) {
      return [];
    }
    const units = this.exporter.unitsOf(projectId);
    const episode = this.exporter.activeEpisodeOf(projectId);
    return this.scoped() && episode ? episodeUnits(units, episode) : units;
  }

  private buildNarrations(): ExporterMedia[] {
    const projectId = this.projectId();
    return projectId === null ? [] : narrationOf(this.exporter.catalogOf(projectId));
  }

  private buildNarrationOptions(): PickerOption[] {
    const none = this.language.translate('exporter.assemble.noNarration');
    const options: PickerOption[] = [{ value: NO_NARRATION, label: none }];
    for (const media of this.narrations()) {
      options.push({ value: media.id, label: media.name, meta: shortTime(media.durationMs) });
    }
    return options;
  }

  private buildRows(): ExporterAssembleRow[] {
    const units = this.units();
    const selected = this.selection() ?? this.defaultSelection(units);
    return units.map(this.rowOf.bind(this, selected));
  }

  private defaultSelection(units: ExporterUnit[]): ReadonlySet<string> {
    if (this.scoped()) {
      return new Set(units.filter(this.isFilledUnit.bind(this)).map(unitIdOf));
    }
    const fallback = units.find(hasFrames) ?? units[0];
    return new Set(fallback ? [fallback.id] : []);
  }

  private isFilledUnit(unit: ExporterUnit): boolean {
    return isFilled(this.rowOf(new Set(), unit));
  }

  private rowOf(selected: ReadonlySet<string>, unit: ExporterUnit): ExporterAssembleRow {
    const narrationId = this.narrationIdOf(unit);
    const narration = this.narrations().find(hasId.bind(null, narrationId));
    return {
      unit,
      narrationId,
      selected: selected.has(unit.id),
      durationMs: Math.max(this.storyDuration(unit), narration?.durationMs ?? 0),
    };
  }

  private narrationIdOf(unit: ExporterUnit): string {
    const choice = this.narrationChoices()[unit.id];
    const mediaId = choice === undefined ? defaultNarration(unit, this.narrations()) : choice;
    return mediaId ?? NO_NARRATION;
  }

  private storyDuration(unit: ExporterUnit): number {
    const projectId = this.projectId();
    const catalog = projectId === null ? [] : this.exporter.catalogOf(projectId);
    return storybookOf(unit, catalog)?.durationMs ?? 0;
  }

  private buildSelectedRows(): ExporterAssembleRow[] {
    return this.rows().filter(isSelected);
  }

  private buildAllSelected(): boolean {
    const filled = this.rows().filter(isFilled);
    return filled.length > 0 && filled.every(isSelected);
  }

  private buildTotal(): string {
    let total = 0;
    for (const row of this.selectedRows()) {
      total += row.durationMs;
    }
    return shortTime(total);
  }

  private buildCanSubmit(): boolean {
    const rows = this.selectedRows();
    return rows.length > 0 && rows.every(isFilled) && !this.loading();
  }

  private syncOpen(): void {
    const projectId = this.projectId();
    untracked(this.openFor.bind(this, projectId));
  }

  private openFor(projectId: number | null): void {
    this.selection.set(null);
    this.narrationChoices.set({});
    if (projectId !== null) {
      void this.exporter.loadAssembleOptions(projectId);
    }
  }
}
