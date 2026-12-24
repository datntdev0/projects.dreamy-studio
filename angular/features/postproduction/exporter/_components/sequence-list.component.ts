import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { EPISODE_SIZE_LIMITS } from '../exporter.episodes.rules';
import { ExporterSequenceRow } from '../exporter.models';
import { shortTime } from '../exporter.rules';
import { ExporterNumberField } from './number-field.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-sequence-list',
  host: { 'data-testid': 'exporter-sequence-list', class: 'contents' },
  imports: [Icon, CoreModule, ExporterNumberField],
  templateUrl: './sequence-list.component.html',
})
export class ExporterSequenceList {
  readonly picked = input.required<string | null>();
  readonly rows = input.required<ExporterSequenceRow[]>();
  readonly size = input.required<number>();
  readonly added = output<void>();
  readonly assembled = output<void>();
  readonly pickedChange = output<string>();
  readonly sizeChange = output<number>();
  readonly limits = EPISODE_SIZE_LIMITS;
  readonly shortTime = shortTime;
}
