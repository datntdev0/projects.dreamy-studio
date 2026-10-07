import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { StorybookBeat } from '@services/models/storybook.models';
import { CoreModule } from '@shared/core.module';

import { StorybookContext } from '../storybook.models';
import { StorybookService } from '../storybook.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storybook-book-picture',
  host: { 'data-testid': 'storybook-book-picture', class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './picture.component.html',
})
export class StorybookBookPicture {
  private readonly storybook = inject(StorybookService);

  readonly ctx = input.required<StorybookContext>();
  readonly beat = input.required<StorybookBeat>();
  readonly working = computed(this.buildWorking.bind(this));

  generate(): void {
    this.storybook.renderBeat(this.ctx(), this.beat());
  }

  upload(): void {
    this.storybook.importImage(this.ctx(), this.beat());
  }

  clear(): void {
    this.storybook.clearImage(this.ctx(), this.beat());
  }

  private buildWorking(): boolean {
    return this.ctx().generation.busy.includes(this.beat().no);
  }
}
