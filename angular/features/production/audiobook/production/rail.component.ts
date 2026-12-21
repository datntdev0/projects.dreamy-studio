import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { LazyList } from '@components/lazy-list';
import { UnitRail } from '@components/unit-rail';
import { UnitRow } from '@components/unit-row';
import { CoreModule } from '@shared/core.module';

import { AudiobookLabels } from '../audiobook.labels';
import { AudiobookContext, RailRow } from '../audiobook.models';
import { AudiobookService } from '../audiobook.service';

function isActiveRow(row: RailRow): boolean {
  return row.active;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-audiobook-production-rail',
  host: { 'data-testid': 'audiobook-production-rail', class: 'contents' },
  imports: [Icon, UnitRail, UnitRow, CoreModule],
  templateUrl: './rail.component.html',
})
export class AudiobookProductionRail {
  protected readonly labels = inject(AudiobookLabels);
  private readonly audiobook = inject(AudiobookService);

  readonly ctx = input.required<AudiobookContext>();
  readonly rows = new LazyList(this.buildRows.bind(this), {
    key: this.buildKey.bind(this),
    pinned: isActiveRow,
  });
  readonly unit = computed(this.buildUnit.bind(this));

  select(row: RailRow): void {
    this.audiobook.selectUnit(this.ctx().projectId, row.unit.id);
  }

  private buildKey(): number {
    return this.ctx().projectId;
  }

  private buildRows(): RailRow[] {
    return this.ctx().rail;
  }

  private buildUnit(): string {
    return this.labels.unit(this.ctx());
  }
}
