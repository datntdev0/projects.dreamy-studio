import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { Icon } from '@components/icon';
import { LazyList, LazySentinel } from '@components/lazy-list';
import { Picker, PickerOption } from '@components/picker';
import { CoreModule } from '@shared/core.module';

import { episodeCode, spanKey } from '../exporter.episodes.rules';
import { ExporterAssembleRow, ExporterPlanEpisode } from '../exporter.models';
import { shortTime } from '../exporter.rules';

export interface ExporterNarrationChange {
  unitId: string;
  mediaId: string;
}

function isFilled(row: ExporterAssembleRow): boolean {
  return row.durationMs > 0;
}

function isIncluded(row: ExporterAssembleRow): boolean {
  return row.selected && row.durationMs > 0;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-assemble-units',
  host: { 'data-testid': 'exporter-assemble-units', class: 'contents' },
  imports: [Icon, CoreModule, LazySentinel, Picker],
  templateUrl: './assemble-units.component.html',
})
export class ExporterAssembleUnits {
  readonly episode = input.required<ExporterPlanEpisode | null>();
  readonly firstUnitId = input<string | null>(null);
  readonly manual = input(false);
  readonly narrationOptions = input.required<PickerOption[]>();
  readonly rows = input.required<ExporterAssembleRow[]>();
  readonly single = input(false);
  readonly allToggle = output<void>();
  readonly breakToggle = output<string>();
  readonly narrationChange = output<ExporterNarrationChange>();
  readonly unitToggle = output<string>();
  readonly lazy = new LazyList(this.rows, { key: this.buildKey.bind(this) });
  readonly allSelected = computed(this.buildAllSelected.bind(this));
  readonly someSelected = computed(this.buildSomeSelected.bind(this));
  readonly code = episodeCode;
  readonly isIncluded = isIncluded;
  readonly shortTime = shortTime;
  readonly spanKey = spanKey;

  pickNarration(unitId: string, mediaId: string): void {
    this.narrationChange.emit({ unitId, mediaId });
  }

  private buildAllSelected(): boolean {
    const filled = this.rows().filter(isFilled);
    return filled.length > 0 && filled.every(isIncluded);
  }

  private buildKey(): string {
    return this.episode()?.key ?? '';
  }

  private buildSomeSelected(): boolean {
    return this.rows().some(isIncluded);
  }
}
