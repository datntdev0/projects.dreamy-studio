import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Icon } from '@components/icon';
import { LibraryKind } from '@services/models/library.models';
import { CoreModule } from '@shared/core.module';

import { LIBRARY_KINDS } from '../library.models';
import { sumCounts } from '../library.rules';
import { LibraryService } from '../library.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-management-inspector-panel',
  imports: [Icon, CoreModule],
  templateUrl: './inspector.panel.html',
  host: { 'data-testid': 'library-management-inspector-panel' },
})
export class LibraryManagementInspectorPanel {
  readonly library = inject(LibraryService);
  readonly kinds = LIBRARY_KINDS;
  total(): number {
    return sumCounts(this.library.summary().assets);
  }
  unfiled(): number {
    return sumCounts(this.library.summary().unfiled);
  }
  count(kind: LibraryKind): number {
    return this.library.summary().unfiled[kind];
  }
}
