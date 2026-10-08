import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption, toPickerOptions } from '@components/picker';
import { PipelineSnapshot } from '@services/models/pipeline.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { fieldValue } from '@shared/utils/dom';

import { PipelineFilter, PipelineGroup } from '../pipeline.models';
import { elapsedMs, formatDuration, isActive, isFinished, kindIcon } from '../pipeline.rules';
import { durationLabel, matchesFilter, matchesQuery, percentOf } from '../pipeline.rules';
import { PIPELINE_FILTER_KEYS, PIPELINE_FILTERS, PIPELINE_STATUS_KEYS } from '../pipeline.rules';
import { startedStamp } from '../pipeline.rules';
import { PipelineService } from '../pipeline.service';

const STATUS_DOTS: Record<string, string> = {
  queued: 'dot-info',
  running: 'dot-running',
  completed: 'dot-success',
  failed: 'dot-danger',
  cancelled: '',
};

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-pipeline-history-sidebar',
  host: { 'data-testid': 'pipeline-history-sidebar', class: 'contents' },
  imports: [Icon, Picker, CoreModule],
  templateUrl: './sidebar.component.html',
})
export class PipelineHistorySidebar {
  private readonly languageService = inject(LanguageService);

  readonly pipelines = inject(PipelineService);
  readonly query = signal('');
  readonly filter = signal<PipelineFilter>('all');
  readonly confirmingClear = signal(false);
  readonly filterOptions = computed(this.buildFilterOptions.bind(this));
  readonly groups = computed(this.buildGroups.bind(this));
  readonly canClear = computed(this.buildCanClear.bind(this));

  isSelected(pipeline: PipelineSnapshot): boolean {
    return this.pipelines.selectedId() === pipeline.id;
  }

  ownerOf(pipeline: PipelineSnapshot): string {
    return this.pipelines.ownerName(pipeline);
  }

  kindOf(pipeline: PipelineSnapshot): string {
    return this.pipelines.kindLabel(pipeline.kind);
  }

  iconOf(pipeline: PipelineSnapshot): string {
    return kindIcon(pipeline.kind);
  }

  percentOf(pipeline: PipelineSnapshot): number {
    return percentOf(pipeline);
  }

  dotOf(pipeline: PipelineSnapshot): string {
    return STATUS_DOTS[pipeline.status] ?? '';
  }

  statusKey(pipeline: PipelineSnapshot): LanguageKey {
    return PIPELINE_STATUS_KEYS[pipeline.status];
  }

  timeOf(pipeline: PipelineSnapshot): string {
    if (isActive(pipeline)) {
      return formatDuration(elapsedMs(pipeline, this.pipelines.now()));
    }
    return `${startedStamp(pipeline)} · ${durationLabel(pipeline)}`;
  }

  select(pipeline: PipelineSnapshot): void {
    this.pipelines.select(pipeline.id);
  }

  onQuery(event: Event): void {
    this.query.set(fieldValue(event));
  }

  onFilter(filter: string): void {
    this.filter.set(filter as PipelineFilter);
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

  private buildFilterOptions(): PickerOption[] {
    return toPickerOptions(PIPELINE_FILTERS, this.filterLabel.bind(this));
  }

  private filterLabel(filter: PipelineFilter): string {
    return this.languageService.translate(PIPELINE_FILTER_KEYS[filter]);
  }

  private buildGroups(): PipelineGroup[] {
    const out: PipelineGroup[] = [];
    for (const group of this.pipelines.groups()) {
      const pipelines = group.pipelines.filter(this.isVisible.bind(this));
      if (pipelines.length > 0) {
        out.push({ ...group, pipelines });
      }
    }
    return out;
  }

  private isVisible(pipeline: PipelineSnapshot): boolean {
    return (
      matchesFilter(pipeline.status, this.filter()) &&
      matchesQuery(
        `${this.ownerOf(pipeline)} ${this.kindOf(pipeline)} #${pipeline.id}`,
        this.query(),
      )
    );
  }

  private buildCanClear(): boolean {
    const busy = this.pipelines.loading() || this.pipelines.clearing();
    return !busy && this.pipelines.history().some(isFinished);
  }
}
