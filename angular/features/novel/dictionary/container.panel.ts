import { ChangeDetectionStrategy, Component, computed, effect, ElementRef } from '@angular/core';
import { inject, input, signal, untracked, viewChild } from '@angular/core';
import { Datatable, DatatableCell, DatatableCellEdit } from '@components/datatable';
import { DatatableColumn, DatatableEmpty, DatatableRowEvent } from '@components/datatable';
import { DatatableSort } from '@components/datatable';
import { Icon } from '@components/icon';
import { Picker, PickerOption, toPickerOptions } from '@components/picker';
import { LayoutService } from '@layout/layout.service';
import { AssistantContextService } from '@services/assistant-context.service';
import { novelScope } from '@services/models/assistant.models';
import { DictDraft, DictEntryType, DictTerm, TargetLang } from '@services/models/novel.models';
import { targetsOf } from '@services/models/novel.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { fieldValue } from '@shared/utils/dom';
import { formatCount } from '@shared/utils/format';

import { NovelDictionaryActionsService } from '../novel.dictionary.actions.service';
import { DictionaryView, DictRow, DictSortKey } from '../novel.dictionary.models';
import { DictTypeFilter } from '../novel.dictionary.models';
import { compareDictRows, DICT_TYPE_KEYS, DICT_TYPES, DRAFT_KEY } from '../novel.dictionary.rules';
import { emptyDraft, matchesDict, toDictRow, toDraftRow } from '../novel.dictionary.rules';
import { NovelDictionaryService } from '../novel.dictionary.service';
import { langPickerOptions, NOVEL_LANG_KEYS } from '../novel.rules';
import { NovelService } from '../novel.service';
import { NovelTranslationService } from '../novel.translation.service';

type DraftField = 'src' | 'dst' | 'note';

interface DictionaryTab {
  excluded: boolean;
  icon: string;
  label: LanguageKey;
}

const TABS: DictionaryTab[] = [
  { excluded: false, icon: 'tag', label: 'novel.dictionary.tab.terms' },
  { excluded: true, icon: 'eye-off', label: 'novel.dictionary.tab.excluded' },
];

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-novel-dictionary-panel',
  imports: [Datatable, DatatableCell, DatatableEmpty, Icon, Picker, CoreModule],
  templateUrl: './container.panel.html',
  host: { class: 'contents' },
})
export class NovelDictionaryPanel {
  private readonly actions = inject(NovelDictionaryActionsService);
  private readonly assistant = inject(AssistantContextService);
  private readonly dictionary = inject(NovelDictionaryService);
  private readonly languageService = inject(LanguageService);
  private readonly layout = inject(LayoutService);
  private readonly novels = inject(NovelService);
  private readonly translation = inject(NovelTranslationService);

  readonly novelId = input.required<number>();
  readonly tabs = TABS;
  readonly draft = signal<DictDraft | null>(null);
  readonly query = signal('');
  readonly sort = signal<DatatableSort | null>(null);
  readonly type = signal<DictTypeFilter>('all');
  readonly draftSource = viewChild<ElementRef<HTMLInputElement>>('draftSource');

  readonly excluded = computed(this.buildExcluded.bind(this));
  readonly filterOptions = computed(this.buildFilterOptions.bind(this));
  readonly hasChapters = computed(this.buildHasChapters.bind(this));
  readonly rows = computed(this.buildRows.bind(this));
  readonly selectedIndex = computed(this.buildSelectedIndex.bind(this));
  readonly sources = computed(this.buildSources.bind(this));
  readonly tableRows = computed(this.buildTableRows.bind(this));
  readonly target = computed(this.buildTarget.bind(this));
  readonly targetOptions = computed(this.buildTargetOptions.bind(this));
  readonly terms = computed(this.buildTerms.bind(this));
  readonly typeOptions = computed(this.buildTypeOptions.bind(this));
  readonly view = computed(this.buildView.bind(this));

  readonly canEditCell = (row: object): boolean =>
    !this.isDraft(row) && !this.entryOf(row).excluded;

  get tableColumns(): DatatableColumn[] {
    return [
      {
        key: 'src',
        label: this.languageService.translate('novel.dictionary.col.src'),
        editable: true,
        sortable: true,
        width: '24%',
      },
      {
        key: 'dst',
        label: this.languageService.translate(NOVEL_LANG_KEYS[this.target()]),
        editable: true,
        sortable: true,
        width: '26%',
      },
      {
        key: 'type',
        label: this.languageService.translate('common.type'),
        editable: true,
        editor: 'select',
        options: this.typeOptions(),
        sortable: true,
        width: '120px',
      },
      {
        key: 'count',
        label: this.languageService.translate('novel.dictionary.col.count'),
        align: 'right',
        sortable: true,
        sortFirst: 'desc',
        width: '96px',
      },
      {
        key: 'note',
        label: this.languageService.translate('common.note'),
        editable: true,
        ellipsis: true,
      },
    ];
  }

  constructor() {
    effect(this.syncNovel.bind(this));
    effect(this.syncCounts.bind(this));
    effect(this.syncDraftFocus.bind(this));
  }

  async addDraft(): Promise<void> {
    const draft = this.draft();
    if (draft && (await this.actions.add(this.novelId(), draft))) {
      this.draft.set(null);
    }
  }

  cancelDraft(): void {
    this.draft.set(null);
  }

  countOf(row: object): string {
    const { count } = this.entryOf(row);
    return count === null ? '' : formatCount(count);
  }

  countOfTab(excluded: boolean): number {
    return this.dictionary.of(this.novelId(), excluded).length;
  }

  entryOf(row: object): DictRow {
    return row as DictRow;
  }

  findTerms(): void {
    this.layout.openAssistant();
    this.assistant.startWith(
      novelScope(this.novelId()),
      this.languageService.translate('novel.dictionary.find.prompt', {
        lang: this.languageService.translate(NOVEL_LANG_KEYS[this.target()]),
      }),
    );
  }

  isDraft(row: object): boolean {
    return this.entryOf(row).key === DRAFT_KEY;
  }

  async onCellEdit(edit: DatatableCellEdit): Promise<void> {
    const row = this.entryOf(edit.row);
    const term = this.dictionary.find(this.novelId(), row.src);
    const value = edit.value.trim();
    const field = edit.key as DraftField | 'type';
    if (!term || value === row[field]) {
      return;
    }
    if (field === 'dst' || field === 'note') {
      await this.actions.translate(this.novelId(), term, this.target(), { [field]: value });
    } else {
      await this.actions.update(this.novelId(), term, { [field]: value });
    }
  }

  onDelete(event: Event): void {
    const term = this.dictionary.selectedOf(this.novelId());
    const typing = (event.target as HTMLElement).closest('input, textarea') !== null;
    if (term && !typing) {
      void this.actions.remove(this.novelId(), term);
    }
  }

  onDraft(field: DraftField, event: Event): void {
    this.patchDraft({ [field]: fieldValue(event) });
  }

  onDraftKeydown(event: KeyboardEvent): void {
    event.stopPropagation();
    if (event.key === 'Enter') {
      void this.addDraft();
    } else if (event.key === 'Escape') {
      this.cancelDraft();
    }
  }

  onDraftType(type: string): void {
    this.patchDraft({ type: type as DictEntryType });
  }

  onDraftTypeKeydown(event: KeyboardEvent): void {
    event.stopPropagation();
    const fromMenu = (event.target as HTMLElement).closest('[popover]') !== null;
    if (event.key === 'Escape' && !fromMenu) {
      this.cancelDraft();
    }
  }

  onQuery(event: Event): void {
    this.query.set(fieldValue(event));
  }

  onRowClick({ row }: DatatableRowEvent): void {
    if (!this.isDraft(row)) {
      this.dictionary.select(this.novelId(), this.entryOf(row).src);
    }
  }

  onTarget(target: string): void {
    this.dictionary.setTarget(this.novelId(), target as TargetLang);
  }

  onType(type: string): void {
    this.type.set(type as DictTypeFilter);
  }

  showTab(excluded: boolean): void {
    this.draft.set(null);
    this.dictionary.show(this.novelId(), excluded);
  }

  startDraft(): void {
    this.query.set('');
    this.dictionary.show(this.novelId(), false);
    this.draft.set(emptyDraft(this.type()));
  }

  typeKey(type: DictEntryType): LanguageKey {
    return DICT_TYPE_KEYS[type];
  }

  private buildExcluded(): boolean {
    return this.view().excluded;
  }

  private buildFilterOptions(): PickerOption[] {
    const label = this.languageService.translate('novel.dictionary.type.all');
    return [{ value: 'all', label }, ...this.typeOptions()];
  }

  private buildHasChapters(): boolean {
    return this.novels.chaptersOf(this.novelId()).length > 0;
  }

  private buildRows(): DictRow[] {
    const counts = this.dictionary.countsOf(this.novelId());
    const rows = this.terms()
      .map(toDictRow.bind(null, counts, this.target()))
      .filter(matchesDict.bind(null, this.query(), this.type()));
    const sort = this.sort();
    if (!sort) {
      return rows;
    }
    const key = sort.key as DictSortKey;
    rows.sort(compareDictRows.bind(null, key, this.typeLabel.bind(this)));
    return sort.direction === 'asc' ? rows : rows.reverse();
  }

  private buildSelectedIndex(): number {
    const { selected } = this.view();
    return selected === null ? -1 : this.tableRows().findIndex((row) => row.key === selected);
  }

  private buildSources(): string {
    const terms = [
      ...this.dictionary.of(this.novelId()),
      ...this.dictionary.of(this.novelId(), true),
    ];
    return terms
      .map((term) => term.src)
      .sort()
      .join('\n');
  }

  private buildTableRows(): DictRow[] {
    const draft = this.draft();
    return draft ? [toDraftRow(draft), ...this.rows()] : this.rows();
  }

  private buildTarget(): TargetLang {
    return this.dictionary.targetOf(this.novelId());
  }

  private buildTargetOptions(): PickerOption[] {
    const targets = targetsOf(this.novels.novelById(this.novelId())?.lang);
    return langPickerOptions(targets, this.languageService);
  }

  private buildTerms(): DictTerm[] {
    return this.dictionary.of(this.novelId(), this.excluded());
  }

  private buildTypeOptions(): PickerOption[] {
    return toPickerOptions(DICT_TYPES, this.typeLabel.bind(this));
  }

  private buildView(): DictionaryView {
    return this.dictionary.viewOf(this.novelId());
  }

  private loadCounts(novelId: number): void {
    void this.dictionary.loadCounts(novelId);
  }

  private openNovel(novelId: number, target: TargetLang): void {
    void this.dictionary.ensure(novelId);
    void this.translation.ensure(novelId, target);
  }

  private patchDraft(patch: Partial<DictDraft>): void {
    const draft = this.draft();
    if (draft) {
      this.draft.set({ ...draft, ...patch });
    }
  }

  private syncCounts(): void {
    const novelId = this.novelId();
    if (this.sources()) {
      untracked(this.loadCounts.bind(this, novelId));
    }
  }

  private syncDraftFocus(): void {
    this.draftSource()?.nativeElement.focus();
  }

  private syncNovel(): void {
    untracked(this.openNovel.bind(this, this.novelId(), this.target()));
  }

  private typeLabel(type: DictEntryType): string {
    return this.languageService.translate(DICT_TYPE_KEYS[type]);
  }
}
