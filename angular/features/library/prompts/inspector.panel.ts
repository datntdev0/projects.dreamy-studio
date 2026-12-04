import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption, toPickerOptions } from '@components/picker';
import { AssetRights, LibraryPrompt, PromptKind } from '@services/models/library.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { formatBytes, formatIsoMinute } from '@shared/utils/format';

import { LibraryConfirmService } from '../library.confirm.service';
import { LibraryDialogsService } from '../library.dialogs.service';
import { charCount, PROMPT_KINDS, promptCode, promptVariables } from '../library.prompts.rules';
import { LibraryPromptService } from '../library.prompts.service';
import { clearTagField, collectionIdOf, collectionPickerOptions } from '../library.rules';
import { collectionPickerValue, enteredTag, libraryErrorKey } from '../library.rules';
import { NEW_COLLECTION, rightsPickerOptions } from '../library.rules';
import { LibraryService } from '../library.service';
const MAX_TAGS = 12;
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-prompts-inspector-panel',
  imports: [Icon, Picker, CoreModule],
  templateUrl: './inspector.panel.html',
  host: { 'data-testid': 'library-prompts-inspector-panel', class: 'contents' },
})
export class LibraryPromptsInspectorPanel {
  readonly promptId = input<number | undefined>();
  readonly prompts = inject(LibraryPromptService);
  readonly library = inject(LibraryService);
  private readonly dialogs = inject(LibraryDialogsService);
  private readonly confirms = inject(LibraryConfirmService);
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  readonly kindOptions = computed(this.buildKindOptions.bind(this));
  readonly collectionOptions = computed(this.buildCollectionOptions.bind(this));
  readonly rightsOptions = computed(this.buildRightsOptions.bind(this));
  readonly prompt = computed(this.buildPrompt.bind(this));
  code(item: LibraryPrompt): string {
    return promptCode(item.id);
  }
  length(item: LibraryPrompt): number {
    return charCount(item.text);
  }
  variables(item: LibraryPrompt): string[] {
    return promptVariables(item.text);
  }
  variableLabel(variable: string): string {
    return `{{${variable}}}`;
  }
  size(item: LibraryPrompt): string {
    return formatBytes(item.size);
  }
  addedAt(item: LibraryPrompt): string {
    return formatIsoMinute(item.createdAt);
  }
  originKey(item: LibraryPrompt): LanguageKey {
    return item.origin === 'app' ? 'library.origin.app' : 'library.origin.upload';
  }
  collectionValue(item: LibraryPrompt): string {
    return collectionPickerValue(item.collectionId);
  }
  nameBlur(item: LibraryPrompt, event: Event): void {
    const field = event.target as HTMLInputElement;
    const name = field.value.trim();
    if (!name || name === item.name) {
      field.value = item.name;
      return;
    }
    void this.save(item, { name }, true);
  }
  setKind(item: LibraryPrompt, value: string): void {
    void this.save(item, { kind: value as PromptKind });
  }
  textChange(item: LibraryPrompt, event: Event): void {
    const field = event.target as HTMLTextAreaElement;
    if (!field.value.trim()) {
      field.value = item.text;
      this.toasts.show(this.languageService.translate('library.error.promptEmpty'), 'warning');
      return;
    }
    void this.save(item, { text: field.value });
  }
  removeTag(item: LibraryPrompt, tag: string): void {
    void this.save(item, { tags: item.tags.filter((value) => value !== tag) });
  }
  addTag(item: LibraryPrompt, event: KeyboardEvent): void {
    const tag = enteredTag(event);
    if (!tag || item.tags.includes(tag) || item.tags.length >= MAX_TAGS) return;
    clearTagField(event);
    void this.save(item, { tags: [...item.tags, tag] });
  }
  setCollection(item: LibraryPrompt, value: string): void {
    if (value === NEW_COLLECTION) {
      this.dialogs.openCreateCollection();
      return;
    }
    void this.save(item, { collectionId: collectionIdOf(value) });
  }
  setRights(item: LibraryPrompt, value: string): void {
    void this.save(item, { rights: value as AssetRights });
  }
  remove(item: LibraryPrompt): void {
    this.confirms.deletePrompts([item.id]);
  }
  private async save(
    item: LibraryPrompt,
    patch: {
      name?: string;
      kind?: PromptKind;
      text?: string;
      tags?: string[];
      collectionId?: number | null;
      rights?: AssetRights;
    },
    renamed = false,
  ): Promise<void> {
    try {
      const updated = await this.prompts.update(item.id, patch);
      if (renamed && updated.name !== patch.name)
        this.toasts.show(
          this.languageService.translate('library.sound.toast.renamed', { name: updated.name }),
          'warning',
        );
    } catch (cause) {
      this.toasts.show(
        this.languageService.translate(libraryErrorKey(cause) as LanguageKey),
        'danger',
      );
    }
  }
  private buildKindOptions(): PickerOption[] {
    return toPickerOptions(PROMPT_KINDS, this.kindLabel.bind(this));
  }
  private kindLabel(kind: PromptKind): string {
    return this.languageService.translate(`library.prompt.kind.${kind}` as LanguageKey);
  }
  private buildCollectionOptions(): PickerOption[] {
    return collectionPickerOptions(
      this.library.collections(),
      this.languageService.translate('library.asset.field.collectionNone'),
      this.languageService.translate('library.asset.field.collectionNew'),
    );
  }
  private buildRightsOptions(): PickerOption[] {
    return rightsPickerOptions(this.languageService.translate.bind(this.languageService));
  }
  private buildPrompt(): LibraryPrompt | null {
    const id = this.promptId();
    if (id === undefined) return this.prompts.selected();
    return this.prompts.items().find(this.hasId.bind(this, id)) ?? null;
  }
  private hasId(id: number, item: LibraryPrompt): boolean {
    return item.id === id;
  }
}
