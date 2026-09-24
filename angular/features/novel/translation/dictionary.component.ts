import { ChangeDetectionStrategy, Component, computed, effect, ElementRef } from '@angular/core';
import { inject, input, signal, untracked, viewChild } from '@angular/core';
import { Datatable, DatatableAction, DatatableCell } from '@components/datatable';
import { DatatableCellEdit, DatatableColumn, DatatableEmpty } from '@components/datatable';
import { Icon } from '@components/icon';
import { Picker, PickerOption, toPickerOptions } from '@components/picker';
import { DictChange, DictDraft, DictEntry, DictEntryType } from '@services/models/novel.models';
import { toNovelError } from '@services/models/novel.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { fieldValue } from '@shared/utils/dom';

import { DICT_TYPE_KEYS, DICT_TYPES, emptyDraft, filterDict } from '../novel.translation.rules';
import { NovelTranslationService } from '../novel.translation.service';

const DRAFT_ID = 0;

type DraftField = 'src' | 'dst' | 'note';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-novel-dictionary',
  imports: [Datatable, DatatableCell, DatatableEmpty, Icon, Picker, CoreModule],
  templateUrl: './dictionary.component.html',
  host: { 'data-testid': 'novel-translation-dictionary' },
})
export class NovelDictionary {
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  private readonly translation = inject(NovelTranslationService);

  readonly novelId = input.required<number>();
  readonly types = DICT_TYPES;
  readonly query = signal('');
  readonly draft = signal<DictDraft | null>(null);
  readonly draftSource = viewChild<ElementRef<HTMLInputElement>>('draftSource');

  readonly all = computed(this.buildAll.bind(this));
  readonly rows = computed(this.buildRows.bind(this));
  readonly tableRows = computed(this.buildTableRows.bind(this));
  readonly typeOptions = computed(this.buildTypeOptions.bind(this));

  readonly tableActions = (row: object): DatatableAction[] => {
    if (this.isDraft(row)) {
      return [];
    }
    return [
      {
        key: 'delete',
        label: this.languageService.translate('novel.translation.dict.delete'),
        icon: 'trash',
        danger: true,
        handler: this.removeRow.bind(this),
      },
    ];
  };

  readonly canEditCell = (row: object): boolean => !this.isDraft(row);

  get tableColumns(): DatatableColumn[] {
    return [
      {
        key: 'src',
        label: this.languageService.translate('novel.translation.dict.col.src'),
        editable: true,
        width: '24%',
      },
      {
        key: 'dst',
        label: this.languageService.translate('novel.translation.dict.col.dst'),
        editable: true,
        width: '24%',
      },
      {
        key: 'type',
        label: this.languageService.translate('novel.translation.dict.col.type'),
        editable: true,
        editor: 'select',
        options: this.typeOptions(),
        width: '160px',
      },
      {
        key: 'note',
        label: this.languageService.translate('novel.translation.dict.col.note'),
        editable: true,
        ellipsis: true,
      },
    ];
  }

  constructor() {
    effect(this.syncDraftFocus.bind(this));
    effect(this.syncNewEntry.bind(this));
  }

  entryOf(row: object): DictEntry {
    return row as DictEntry;
  }

  isDraft(row: object): boolean {
    return this.entryOf(row).id === DRAFT_ID;
  }

  typeKey(type: DictEntryType): LanguageKey {
    return DICT_TYPE_KEYS[type];
  }

  onQuery(event: Event): void {
    this.query.set(fieldValue(event));
  }

  startDraft(): void {
    this.query.set('');
    this.draft.set(emptyDraft());
  }

  cancelDraft(): void {
    this.draft.set(null);
  }

  onDraft(field: DraftField, event: Event): void {
    const draft = this.draft();
    if (draft) {
      this.draft.set({ ...draft, [field]: fieldValue(event) });
    }
  }

  onDraftType(type: string): void {
    const draft = this.draft();
    if (draft) {
      this.draft.set({ ...draft, type: type as DictEntryType });
    }
  }

  onDraftTypeKeydown(event: KeyboardEvent): void {
    event.stopPropagation();
    const fromMenu = (event.target as HTMLElement).closest('[popover]') !== null;
    if (event.key === 'Escape' && !fromMenu) {
      this.cancelDraft();
    }
  }

  async addDraft(): Promise<void> {
    const draft = this.draft();
    if (!draft) {
      return;
    }
    if (!draft.src.trim() || !draft.dst.trim()) {
      this.toasts.show(
        this.languageService.translate('novel.translation.dict.required'),
        'warning',
      );
      return;
    }
    try {
      const change = await this.translation.addEntry(this.novelId(), draft);
      this.draft.set(null);
      this.announce(change, 'novel.translation.dict.added', 'novel.translation.dict.addedFlagged');
    } catch (cause) {
      this.fail(cause);
    }
  }

  onDraftKeydown(event: KeyboardEvent): void {
    event.stopPropagation();
    if (event.key === 'Enter') {
      void this.addDraft();
    } else if (event.key === 'Escape') {
      this.cancelDraft();
    }
  }

  async onCellEdit(edit: DatatableCellEdit): Promise<void> {
    const entry = this.entryOf(edit.row);
    const value = edit.value.trim();
    if (edit.key === 'type') {
      await this.update(entry, { type: value as DictEntryType });
      return;
    }
    const field = edit.key as DraftField;
    if ((field === 'src' || field === 'dst') && !value) {
      this.toasts.show(
        this.languageService.translate('novel.translation.dict.emptyField'),
        'warning',
      );
      return;
    }
    if (value !== entry[field]) {
      await this.update(entry, { [field]: value });
    }
  }

  removeRow(row: object): void {
    void this.remove(this.entryOf(row));
  }

  async remove(entry: DictEntry): Promise<void> {
    try {
      await this.translation.removeEntry(this.novelId(), entry.id);
      this.toasts.show(this.languageService.translate('novel.translation.dict.deleted'), 'success');
    } catch (cause) {
      this.fail(cause);
    }
  }

  private async update(entry: DictEntry, patch: Partial<DictDraft>): Promise<void> {
    try {
      const change = await this.translation.updateEntry(this.novelId(), entry.id, patch);
      if (change) {
        this.announce(
          change,
          'novel.translation.dict.saved',
          'novel.translation.dict.savedFlagged',
        );
      }
    } catch (cause) {
      this.fail(cause);
    }
  }

  private announce(change: DictChange, plain: LanguageKey, flagged: LanguageKey): void {
    const message =
      change.flagged > 0
        ? this.languageService.translate(flagged, { count: change.flagged })
        : this.languageService.translate(plain);
    this.toasts.show(message, change.flagged > 0 ? 'warning' : 'success');
  }

  private fail(cause: unknown): void {
    const error = toNovelError(cause);
    if (error.code === 'dictionary_duplicate') {
      this.toasts.show(
        this.languageService.translate('novel.error.dictionaryDuplicate'),
        'warning',
      );
      return;
    }
    const detail = error.detail;
    this.toasts.show(this.languageService.translate('novel.error.generic', { detail }), 'danger');
  }

  private buildAll(): DictEntry[] {
    return this.translation.of(this.novelId()).dict;
  }

  private buildRows(): DictEntry[] {
    return filterDict(this.all(), this.query());
  }

  private buildTableRows(): DictEntry[] {
    const draft = this.draft();
    return draft ? [{ id: DRAFT_ID, ...draft }, ...this.rows()] : this.rows();
  }

  private buildTypeOptions(): PickerOption[] {
    return toPickerOptions(this.types, this.typeLabel.bind(this));
  }

  private typeLabel(type: DictEntryType): string {
    return this.languageService.translate(DICT_TYPE_KEYS[type]);
  }

  private syncNewEntry(): void {
    if (this.translation.viewOf(this.novelId()).newEntry) {
      untracked(this.openDraft.bind(this));
    }
  }

  private openDraft(): void {
    this.translation.consumeEntry(this.novelId());
    this.startDraft();
  }

  private syncDraftFocus(): void {
    this.draftSource()?.nativeElement.focus();
  }
}
