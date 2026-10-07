import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { TabsService } from '@layout/tabs.service';
import { CoreModule } from '@shared/core.module';

import { StorybookContext } from '../storybook.models';
import { StorybookService } from '../storybook.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storybook-book-empty',
  host: { 'data-testid': 'storybook-book-empty', class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './empty.component.html',
})
export class StorybookBookEmpty {
  private readonly tabs = inject(TabsService);
  private readonly storybook = inject(StorybookService);

  readonly ctx = input.required<StorybookContext>();
  readonly canCreate = computed(this.buildCanCreate.bind(this));

  openWorkflows(): void {
    this.tabs.openWorkflows();
  }

  create(): void {
    this.storybook.createBeats(this.ctx());
  }

  private buildCanCreate(): boolean {
    const chapter = this.ctx().chapter;
    return chapter !== null && chapter.beats.length === 0 && chapter.blocks.length > 0;
  }
}
