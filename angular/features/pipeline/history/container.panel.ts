import { ChangeDetectionStrategy, Component, computed, inject, OnInit } from '@angular/core';
import { signal } from '@angular/core';
import { Datatable, DatatableCell, DatatableColumn } from '@components/datatable';
import { DatatableRowEvent } from '@components/datatable';
import { Icon } from '@components/icon';
import { Picker, PickerOption, toPickerOptions } from '@components/picker';
import { PipelineSnapshot, PipelineStatus } from '@services/models/pipeline.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { fieldValue } from '@shared/utils/dom';

import { PipelineStrip } from '../_components/strip.component';
import { PipelineFilter } from '../pipeline.models';
import { durationLabel, isFinished, kindIcon, kindKey, matchesFilter } from '../pipeline.rules';
import { matchesQuery, percentOf, PIPELINE_FILTER_KEYS, PIPELINE_FILTERS } from '../pipeline.rules';
import { PIPELINE_STATUS_BADGES, PIPELINE_STATUS_KEYS, startedStamp } from '../pipeline.rules';
import { PipelineService } from '../pipeline.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-pipeline-history-panel',
  host: { 'data-testid': 'pipeline-history-panel', class: 'contents' },
  imports: [Datatable, DatatableCell, Icon, Picker, CoreModule, PipelineStrip],
  templateUrl: './container.panel.html',
})
export class PipelineHistoryPanel implements OnInit {
  private readonly languageService = inject(LanguageService);

  readonly pipelines = inject(PipelineService);
  readonly filters = PIPELINE_FILTERS;
  readonly query = signal('');
  readonly filter = signal<PipelineFilter>('all');
  readonly visible = computed(this.buildVisible.bind(this));
  readonly filterActive = computed(this.buildFilterActive.bind(this));
  readonly filterOptions = computed(this.buildFilterOptions.bind(this));
  readonly confirmingClear = signal(false);
  readonly canClear = computed(this.buildCanClear.bind(this));
  readonly tableRowClass = this.rowClassOf.bind(this);

  get tableColumns(): DatatableColumn[] {
    return [
      { key: 'novel', label: this.languageService.translate('pipeline.col.novel'), ellipsis: true },
      {
        key: 'started',
        label: this.languageService.translate('pipeline.col.started'),
        width: '148px',
      },
      {
        key: 'status',
        label: this.languageService.translate('common.status'),
        width: '112px',
      },
      {
        key: 'progress',
        label: this.languageService.translate('common.progress'),
        width: '200px',
      },
    ];
  }

  ngOnInit(): void {
    void this.pipelines.load();
  }

  snapshotOf(row: object): PipelineSnapshot {
    return row as PipelineSnapshot;
  }

  novelOf(pipeline: PipelineSnapshot): string {
    return this.pipelines.ownerName(pipeline);
  }

  kindOf(pipeline: PipelineSnapshot): LanguageKey | null {
    return kindKey(pipeline.kind);
  }

  iconOf(pipeline: PipelineSnapshot): string {
    return kindIcon(pipeline.kind);
  }

  stampOf(pipeline: PipelineSnapshot): string {
    return startedStamp(pipeline);
  }

  percent(pipeline: PipelineSnapshot): number {
    return percentOf(pipeline);
  }

  durationOf(pipeline: PipelineSnapshot): string {
    return durationLabel(pipeline);
  }

  statusKey(status: PipelineStatus): LanguageKey {
    return PIPELINE_STATUS_KEYS[status];
  }

  statusBadge(status: PipelineStatus): string {
    return PIPELINE_STATUS_BADGES[status];
  }

  onQuery(event: Event): void {
    this.query.set(fieldValue(event));
  }

  onFilter(filter: string): void {
    this.filter.set(filter as PipelineFilter);
  }

  clearFilters(): void {
    this.query.set('');
    this.filter.set('all');
  }

  onRowClick(event: DatatableRowEvent): void {
    this.pipelines.openLog(this.snapshotOf(event.row).id);
  }

  refresh(): void {
    void this.pipelines.load();
  }

  askClear(): void {
    this.confirmingClear.set(true);
  }

  cancelClear(): void {
    this.confirmingClear.set(false);
  }

  async confirmClear(): Promise<void> {
    this.confirmingClear.set(false);
    await this.pipelines.clearHistory();
  }

  private rowClassOf(row: object): Record<string, boolean> {
    return { 'is-selected': this.pipelines.selectedId() === this.snapshotOf(row).id };
  }

  private buildCanClear(): boolean {
    const busy = this.pipelines.loading() || this.pipelines.clearing();
    return !busy && this.pipelines.history().some(isFinished);
  }

  private buildFilterOptions(): PickerOption[] {
    return toPickerOptions(this.filters, this.filterLabel.bind(this));
  }

  private filterLabel(filter: PipelineFilter): string {
    return this.languageService.translate(PIPELINE_FILTER_KEYS[filter]);
  }

  private buildFilterActive(): boolean {
    return this.query().trim() !== '' || this.filter() !== 'all';
  }

  private buildVisible(): PipelineSnapshot[] {
    const out: PipelineSnapshot[] = [];
    for (const pipeline of this.pipelines.history()) {
      if (
        matchesFilter(pipeline.status, this.filter()) &&
        matchesQuery(this.novelOf(pipeline), this.query())
      ) {
        out.push(pipeline);
      }
    }
    return out;
  }
}
