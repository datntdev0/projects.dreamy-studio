import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { LazySentinel, LazyWindow } from '@components/lazy-list';
import { Resizer } from '@components/resizer';
import { UnitRailService } from '@layout/unit-rail.service';
import { CoreModule } from '@shared/core.module';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ds-unit-rail',
  host: { class: 'contents' },
  imports: [LazySentinel, Resizer, CoreModule],
  templateUrl: './unit-rail.html',
})
export class UnitRail {
  protected readonly rail = inject(UnitRailService);

  readonly testId = input.required<string>();
  readonly headTestId = input.required<string>();
  readonly listTestId = input.required<string>();
  readonly heading = input.required<string>();
  readonly done = input.required<number>();
  readonly total = input.required<number>();
  readonly percent = input.required<number>();
  readonly listRole = input('tree');
  readonly lazy = input<LazyWindow | null>(null);
}
