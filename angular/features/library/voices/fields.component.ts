import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { output } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { AssetRights } from '@services/models/library.models';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';

import { LibraryDialogsService } from '../library.dialogs.service';
import { clearTagField, collectionIdOf, collectionPickerOptions } from '../library.rules';
import { collectionPickerValue, enteredTag, NEW_COLLECTION } from '../library.rules';
import { rightsPickerOptions } from '../library.rules';
import { LibraryService } from '../library.service';

const MAX_TAGS = 12;

function isOtherTag(removed: string, tag: string): boolean {
  return tag !== removed;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-voices-fields',
  imports: [Icon, Picker, CoreModule],
  templateUrl: './fields.component.html',
  host: { 'data-testid': 'library-voices-fields', class: 'contents' },
})
export class LibraryVoicesFields {
  readonly fieldId = input.required<string>();
  readonly tags = input.required<string[]>();
  readonly collectionId = input.required<number | null>();
  readonly rights = input.required<AssetRights>();
  readonly tagsChange = output<string[]>();
  readonly collectionChange = output<number | null>();
  readonly rightsChange = output<AssetRights>();
  readonly library = inject(LibraryService);
  private readonly dialogs = inject(LibraryDialogsService);
  private readonly languageService = inject(LanguageService);
  readonly maxTags = MAX_TAGS;
  readonly collectionOptions = computed(this.buildCollectionOptions.bind(this));
  readonly collectionValue = computed(this.buildCollectionValue.bind(this));
  readonly rightsOptions = computed(this.buildRightsOptions.bind(this));

  isFull(): boolean {
    return this.tags().length >= MAX_TAGS;
  }

  removeTag(tag: string): void {
    this.tagsChange.emit(this.tags().filter(isOtherTag.bind(null, tag)));
  }

  addTag(event: KeyboardEvent): void {
    const tag = enteredTag(event);
    if (!tag || this.tags().includes(tag) || this.isFull()) return;
    clearTagField(event);
    this.tagsChange.emit([...this.tags(), tag]);
  }

  setCollection(value: string): void {
    if (value === NEW_COLLECTION) {
      this.dialogs.openCreateCollection();
      return;
    }
    this.collectionChange.emit(collectionIdOf(value));
  }

  setRights(value: string): void {
    this.rightsChange.emit(value as AssetRights);
  }

  private buildCollectionOptions(): PickerOption[] {
    return collectionPickerOptions(
      this.library.collections(),
      this.languageService.translate('library.asset.field.collectionNone'),
      this.languageService.translate('library.asset.field.collectionNew'),
    );
  }

  private buildCollectionValue(): string {
    return collectionPickerValue(this.collectionId());
  }

  private buildRightsOptions(): PickerOption[] {
    return rightsPickerOptions(this.languageService.translate.bind(this.languageService));
  }
}
