import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { CoreModule } from '@shared/core.module';

import { LibraryService } from '../library.service';
import { LibraryCollectionAssets } from './assets.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-collection-panel',
  imports: [CoreModule, LibraryCollectionAssets],
  templateUrl: './container.panel.html',
  host: { 'data-testid': 'library-collection-panel', class: 'contents' },
})
export class LibraryCollectionPanel {
  readonly collectionId = input.required<number>();
  readonly library = inject(LibraryService);
  collection() {
    return this.library.collectionById(this.collectionId());
  }
}
