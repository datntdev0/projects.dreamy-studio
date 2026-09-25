import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Icon } from '@components/icon';
import { KindCounts, LibraryTag } from '@services/models/library.models';
import { CoreModule } from '@shared/core.module';
import { fieldValue } from '@shared/utils/dom';

import { LibraryDialogsService } from '../library.dialogs.service';
import { LIBRARY_KINDS } from '../library.models';
import { sumCounts } from '../library.rules';
import { LibraryService } from '../library.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-management-panel',
  imports: [Icon, CoreModule],
  templateUrl: './container.panel.html',
  host: { 'data-testid': 'library-management-panel' },
})
export class LibraryManagementPanel {
  readonly library = inject(LibraryService);
  readonly kinds = LIBRARY_KINDS;
  private readonly dialogs = inject(LibraryDialogsService);
  total(counts: KindCounts): number {
    return sumCounts(counts);
  }
  unfiled(): number {
    return sumCounts(this.library.summary().unfiled);
  }
  setQuery(event: Event): void {
    this.library.setTaxonomyQuery(fieldValue(event));
  }
  selectCollection(id: number): void {
    this.library.selectCollection(id);
  }
  selectTag(tag: string): void {
    this.library.selectTag(tag);
  }
  selected(kind: 'col' | 'tag', id: number | string): boolean {
    const value = this.library.taxonomySelection();
    return value?.kind === kind && value.id === id;
  }
  create(): void {
    this.dialogs.openCreateCollection();
  }
  trackTag(tag: LibraryTag): string {
    return tag.tag;
  }
}
