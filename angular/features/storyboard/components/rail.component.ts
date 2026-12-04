import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { Resizer } from '@components/resizer';
import { UnitRailService } from '@layout/unit-rail.service';
import { CoreModule } from '@shared/core.module';

import { ChapterRow, StoryboardContext } from '../storyboard.models';
import { StoryboardService } from '../storyboard.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storyboard-rail',
  host: { 'data-testid': 'storyboard-rail', class: 'contents' },
  imports: [Icon, Resizer, CoreModule],
  templateUrl: './rail.component.html',
})
export class StoryboardRail {
  private readonly storyboards = inject(StoryboardService);
  protected readonly rail = inject(UnitRailService);

  readonly ctx = input.required<StoryboardContext>();

  select(row: ChapterRow): void {
    this.storyboards.selectChapter(this.ctx().projectId, row.chapter.id);
  }

  doneCount(): number {
    return this.ctx().rows.filter((row) => row.progress.status === 'done').length;
  }

  percent(): number {
    const total = this.ctx().rows.length;
    return total === 0 ? 0 : Math.round((this.doneCount() / total) * 100);
  }

  pad(no: number): string {
    return String(no).padStart(2, '0');
  }
}
