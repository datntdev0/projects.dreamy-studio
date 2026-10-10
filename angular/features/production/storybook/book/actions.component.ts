import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { StorybookBeat } from '@services/models/storybook.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { blockIndex } from '../storybook.edit.rules';
import { StorybookContext } from '../storybook.models';
import { StorybookService } from '../storybook.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storybook-book-actions',
  host: { 'data-testid': 'storybook-book-actions', class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './actions.component.html',
})
export class StorybookBookActions {
  private readonly storybook = inject(StorybookService);

  readonly ctx = input.required<StorybookContext>();
  readonly beat = input.required<StorybookBeat>();
  readonly working = computed(this.buildWorking.bind(this));
  readonly drawLabel = computed(this.buildDrawLabel.bind(this));
  readonly canSplit = computed(this.buildCanSplit.bind(this));
  readonly canRemove = computed(this.buildCanRemove.bind(this));

  generate(): void {
    this.storybook.renderBeat(this.ctx(), this.beat());
  }

  upload(): void {
    this.storybook.importImage(this.ctx(), this.beat());
  }

  clear(): void {
    this.storybook.clearImage(this.ctx(), this.beat());
  }

  split(): void {
    this.storybook.splitBeat(this.ctx(), this.beat());
  }

  remove(): void {
    this.storybook.removeBeat(this.ctx(), this.beat());
  }

  private buildWorking(): boolean {
    return this.ctx().generation.busy.includes(this.beat().no);
  }

  private buildDrawLabel(): LanguageKey {
    if (this.working()) {
      return 'storybook.pic.drawing';
    }
    return this.beat().image ? 'storybook.pic.redraw' : 'storybook.pic.draw';
  }

  private buildCanSplit(): boolean {
    const chapter = this.ctx().chapter;
    const beat = this.beat();
    if (!chapter) {
      return false;
    }
    const first = blockIndex(chapter, beat.from);
    return first >= 0 && blockIndex(chapter, beat.to) > first;
  }

  private buildCanRemove(): boolean {
    return (this.ctx().chapter?.beats.length ?? 0) > 1;
  }
}
