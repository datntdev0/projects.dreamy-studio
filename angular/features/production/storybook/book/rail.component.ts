import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { Resizer } from '@components/resizer';
import { UnitRailService } from '@layout/unit-rail.service';
import { CoreModule } from '@shared/core.module';
import { durationText } from '@shared/utils/format';

import { StorybookContext, StorybookRailRow } from '../storybook.models';
import { chapterTitle, chapterTotalMs } from '../storybook.rules';
import { StorybookService } from '../storybook.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storybook-book-rail',
  host: { 'data-testid': 'storybook-book-rail', class: 'contents' },
  imports: [Icon, Resizer, CoreModule],
  templateUrl: './rail.component.html',
})
export class StorybookBookRail {
  protected readonly rail = inject(UnitRailService);
  private readonly storybook = inject(StorybookService);

  readonly ctx = input.required<StorybookContext>();
  readonly chapterTitle = chapterTitle;

  select(row: StorybookRailRow): void {
    this.storybook.selectChapter(this.ctx().projectId, row.chapter.id);
  }

  selectOnKey(event: Event, row: StorybookRailRow): void {
    event.preventDefault();
    this.select(row);
  }

  pad(no: number): string {
    return String(no).padStart(2, '0');
  }

  duration(row: StorybookRailRow): string {
    return durationText(chapterTotalMs(row.chapter));
  }
}
