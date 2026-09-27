import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { LibraryKind, LibraryTag } from '@services/models/library.models';
import { CoreModule } from '@shared/core.module';
import { fieldValue } from '@shared/utils/dom';

import { LibraryConfirmService } from '../library.confirm.service';
import { LIBRARY_KINDS, normalizeTag, sumCounts } from '../library.rules';
import { LibraryService } from '../library.service';

function mergeOption(row: LibraryTag): PickerOption {
  return { value: row.tag, label: row.tag };
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-management-tag-panel',
  imports: [Icon, Picker, CoreModule],
  templateUrl: './tag.panel.html',
  host: { 'data-testid': 'library-management-tag-panel', class: 'contents' },
})
export class LibraryManagementTagPanel {
  readonly tag = input.required<string>();
  readonly library = inject(LibraryService);
  readonly kinds = LIBRARY_KINDS;
  private readonly confirms = inject(LibraryConfirmService);
  readonly mergeOptions = computed(this.buildMergeOptions.bind(this));
  row() {
    return this.library.tags().find(this.matchesTag.bind(this));
  }
  total(item: LibraryTag): number {
    return sumCounts(item.counts);
  }
  count(item: LibraryTag, kind: LibraryKind): number {
    return item.counts[kind];
  }
  rename(event: Event): void {
    const old = this.tag();
    const next = normalizeTag(fieldValue(event));
    if (!next || next === old) return;
    if (this.library.tags().some(this.matchesOtherTag.bind(this, next, old))) {
      this.confirms.confirmTag('merge', old, next);
      return;
    }
    void this.library.renameTag(old, next);
  }
  merge(target: string): void {
    if (target) this.confirms.confirmTag('merge', this.tag(), target);
  }
  delete(): void {
    this.confirms.confirmTag('delete', this.tag(), '');
  }
  viewResources(kind: LibraryKind): void {
    this.library.viewTag(kind, this.tag());
  }
  private buildMergeOptions(): PickerOption[] {
    return this.library.tags().filter(this.isOtherTag.bind(this)).map(mergeOption);
  }
  private isOtherTag(row: LibraryTag): boolean {
    return row.tag !== this.tag();
  }
  private matchesTag(row: LibraryTag): boolean {
    return row.tag === this.tag();
  }
  private matchesOtherTag(next: string, old: string, row: LibraryTag): boolean {
    return row.tag === next && row.tag !== old;
  }
}
