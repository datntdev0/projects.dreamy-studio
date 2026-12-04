import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { LibraryManagementExplorer } from '@features/library/management/explorer.component';
import { NovelExplorer } from '@features/novel/management/explorer.component';
import { ProjectManagementExplorer } from '@features/project/management/explorer.component';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { RAIL_ITEMS, RailItem } from '../layout.models';
import { LayoutService } from '../layout.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-explorer',
  host: { class: 'contents' },
  imports: [
    Button,
    Icon,
    CoreModule,
    NovelExplorer,
    ProjectManagementExplorer,
    LibraryManagementExplorer,
  ],
  templateUrl: './explorer.html',
})
export class Explorer {
  readonly layout = inject(LayoutService);
  readonly titleKey = computed(this.activeTitleKey.bind(this));

  private activeTitleKey(): LanguageKey {
    return RAIL_ITEMS.find(this.isActiveItem.bind(this))?.labelKey ?? 'main.explorer.label';
  }

  private isActiveItem(item: RailItem): boolean {
    return item.id === this.layout.rail();
  }
}
