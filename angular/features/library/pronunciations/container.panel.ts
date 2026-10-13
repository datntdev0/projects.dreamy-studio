import { ChangeDetectionStrategy, Component, HostListener, inject, OnInit } from '@angular/core';
import { Datatable, DatatableCell, DatatableColumn } from '@components/datatable';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { fieldValue, isDeleteShortcut, isModalOpen } from '@shared/utils/dom';

import { LibraryVoicesMode } from '../_components/voices-mode.component';
import { LibraryPronunciationDialog } from '../_dialogs/pronunciation.dialog';
import { PronunciationEntry } from '../library.pronunciations.models';
import { voiceNames } from '../library.pronunciations.rules';
import { LibraryPronunciationService } from '../library.pronunciations.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-pronunciations-panel',
  imports: [
    Datatable,
    DatatableCell,
    Icon,
    CoreModule,
    LibraryPronunciationDialog,
    LibraryVoicesMode,
  ],
  templateUrl: './container.panel.html',
  host: { 'data-testid': 'library-pronunciations-panel', class: 'contents' },
})
export class LibraryPronunciationsPanel implements OnInit {
  readonly pronunciations = inject(LibraryPronunciationService);
  private readonly languageService = inject(LanguageService);
  private readonly translate = this.languageService.translate.bind(this.languageService);

  readonly tableRowClass = (row: object): Record<string, boolean> => ({
    'is-selected': this.pronunciations.selectedId() === this.entryOf(row).id,
    'is-disabled': !this.entryOf(row).enabled,
  });

  ngOnInit(): void {
    void this.pronunciations.ensureLoaded();
  }

  get tableColumns(): DatatableColumn[] {
    return [
      { key: 'term', label: this.translate('library.pronunciation.field.term'), width: '20%' },
      {
        key: 'pronunciation',
        label: this.translate('library.pronunciation.field.pronunciation'),
        width: '20%',
      },
      { key: 'note', label: this.translate('library.pronunciation.field.note'), ellipsis: true },
      { key: 'scope', label: this.translate('library.pronunciation.column.scope'), width: '190px' },
      {
        key: 'status',
        label: this.translate('library.pronunciation.column.status'),
        width: '120px',
      },
    ];
  }

  entryOf(row: object): PronunciationEntry {
    return row as PronunciationEntry;
  }

  scopeTitle(entry: PronunciationEntry): string | null {
    return entry.scope === 'voices' ? voiceNames(entry, this.pronunciations.voices()) : null;
  }

  onQuery(event: Event): void {
    this.pronunciations.query.set(fieldValue(event));
  }

  clearQuery(): void {
    this.pronunciations.query.set('');
  }

  hasQuery(): boolean {
    return this.pronunciations.query().trim().length > 0;
  }

  openCreate(): void {
    this.pronunciations.openCreate();
  }

  onRowSelected(index: number): void {
    const item = this.pronunciations.visible()[index];
    if (item) this.pronunciations.select(item.id);
  }

  @HostListener('document:keydown', ['$event'])
  onDeleteKey(event: KeyboardEvent): void {
    const id = this.pronunciations.selectedId();
    if (
      !isDeleteShortcut(event) ||
      id === null ||
      this.pronunciations.createOpen() ||
      isModalOpen()
    ) {
      return;
    }
    void this.pronunciations.confirmRemove(id);
  }
}
