import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { StorybookBeat } from '@services/models/storybook.models';
import { CoreModule } from '@shared/core.module';
import { durationText } from '@shared/utils/format';

import { StorybookBeatRow, StorybookContext } from '../storybook.models';
import { StorybookService } from '../storybook.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storybook-book-stage',
  host: { 'data-testid': 'storybook-book-stage', class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './stage.component.html',
})
export class StorybookBookStage {
  private readonly storybook = inject(StorybookService);

  readonly ctx = input.required<StorybookContext>();
  readonly shown = computed(this.buildShown.bind(this));
  readonly clock = computed(this.buildClock.bind(this));

  url(path: string): string {
    return this.storybook.imageUrl(path);
  }

  toggle(): void {
    this.storybook.togglePlay(this.ctx());
  }

  previous(): void {
    this.storybook.stepBeat(this.ctx(), -1);
  }

  next(): void {
    this.storybook.stepBeat(this.ctx(), 1);
  }

  select(row: StorybookBeatRow): void {
    this.storybook.selectBeat(this.ctx(), row.beat);
  }

  private buildShown(): StorybookBeat[] {
    const focus = this.ctx().focus;
    return focus ? [focus] : [];
  }

  private buildClock(): string {
    const stage = this.ctx().stage;
    return `${durationText(stage.positionMs)} / ${durationText(stage.totalMs)}`;
  }
}
