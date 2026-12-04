import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { Resizer } from '@components/resizer';
import { UnitRailService } from '@layout/unit-rail.service';
import { CoreModule } from '@shared/core.module';

import { AudiobookLabels } from '../audiobook.labels';
import { AudiobookContext, RailRow } from '../audiobook.models';
import { AudiobookService } from '../audiobook.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-audiobook-production-rail',
  host: { 'data-testid': 'audiobook-production-rail', class: 'contents' },
  imports: [Icon, Resizer, CoreModule],
  templateUrl: './rail.component.html',
})
export class AudiobookProductionRail {
  protected readonly rail = inject(UnitRailService);
  protected readonly labels = inject(AudiobookLabels);
  private readonly audiobook = inject(AudiobookService);

  readonly ctx = input.required<AudiobookContext>();
  readonly unit = computed(this.buildUnit.bind(this));
  readonly unitLower = computed(this.buildUnitLower.bind(this));

  select(row: RailRow): void {
    this.audiobook.selectUnit(this.ctx().projectId, row.unit.id);
  }

  selectOnKey(event: Event, row: RailRow): void {
    event.preventDefault();
    this.select(row);
  }

  private buildUnit(): string {
    return this.labels.unit(this.ctx());
  }

  private buildUnitLower(): string {
    return this.labels.unitLower(this.ctx());
  }
}
