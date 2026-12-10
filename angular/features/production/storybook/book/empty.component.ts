import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { TabsService } from '@layout/tabs.service';
import { CoreModule } from '@shared/core.module';

import { StorybookContext } from '../storybook.models';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storybook-book-empty',
  host: { 'data-testid': 'storybook-book-empty', class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './empty.component.html',
})
export class StorybookBookEmpty {
  private readonly tabs = inject(TabsService);

  readonly ctx = input.required<StorybookContext>();

  openWorkflows(): void {
    this.tabs.openWorkflows();
  }
}
