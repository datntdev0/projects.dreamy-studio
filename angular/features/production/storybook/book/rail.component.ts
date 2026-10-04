import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { UnitRail } from '@components/unit-rail';
import { UnitRow } from '@components/unit-row';
import { CoreModule } from '@shared/core.module';
import { durationText } from '@shared/utils/format';

import { StorybookContext, StorybookRailRow } from '../storybook.models';
import { chapterTitle, chapterTotalMs } from '../storybook.rules';
import { StorybookService } from '../storybook.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storybook-book-rail',
  host: { 'data-testid': 'storybook-book-rail', class: 'contents' },
  imports: [Icon, UnitRail, UnitRow, CoreModule],
  templateUrl: './rail.component.html',
})
export class StorybookBookRail {
  private readonly storybook = inject(StorybookService);

  readonly ctx = input.required<StorybookContext>();
  readonly chapterTitle = chapterTitle;

  select(row: StorybookRailRow): void {
    this.storybook.selectChapter(this.ctx().projectId, row.chapter.id);
  }

  duration(row: StorybookRailRow): string {
    return durationText(chapterTotalMs(row.chapter));
  }
}
