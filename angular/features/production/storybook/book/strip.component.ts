import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';
import { durationText } from '@shared/utils/format';

import { StorybookBeatRow, StorybookContext } from '../storybook.models';
import { StorybookService } from '../storybook.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storybook-book-strip',
  host: { 'data-testid': 'storybook-book-strip', class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './strip.component.html',
})
export class StorybookBookStrip {
  private readonly storybook = inject(StorybookService);

  readonly ctx = input.required<StorybookContext>();

  url(path: string): string {
    return this.storybook.imageUrl(path);
  }

  start(row: StorybookBeatRow): string {
    return durationText(row.beat.startMs);
  }

  select(row: StorybookBeatRow): void {
    this.storybook.selectBeat(this.ctx(), row.beat);
  }

  selectOnKey(event: Event, row: StorybookBeatRow): void {
    event.preventDefault();
    this.select(row);
  }
}
