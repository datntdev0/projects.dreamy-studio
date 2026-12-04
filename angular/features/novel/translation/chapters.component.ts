import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Datatable, DatatableCell, DatatableColumn } from '@components/datatable';
import { Icon } from '@components/icon';
import { Picker, PickerOption, toPickerOptions } from '@components/picker';
import { ChapterRow, toNovelError } from '@services/models/novel.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { fieldValue } from '@shared/utils/dom';
import { formatCount } from '@shared/utils/format';

import { NovelDialogsService } from '../novel.dialogs.service';
import { TranslationStatus } from '../novel.models';
import { matchesChapter } from '../novel.rules';
import { NovelService } from '../novel.service';
import { ChapterFilter } from '../novel.translation.models';
import { CHAPTER_FILTER_KEYS, CHAPTER_FILTERS } from '../novel.translation.rules';
import { CHAPTER_ROW_LIMIT, matchesChapterFilter, STATUS_BADGES } from '../novel.translation.rules';
import { STATUS_KEYS } from '../novel.translation.rules';
import { NovelTranslationService } from '../novel.translation.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-novel-translation-chapters',
  imports: [Datatable, DatatableCell, Icon, Picker, CoreModule],
  templateUrl: './chapters.component.html',
  host: { 'data-testid': 'novel-translation-pipeline', class: 'contents' },
})
export class NovelTranslationChapters {
  private readonly novels = inject(NovelService);
  private readonly dialogs = inject(NovelDialogsService);
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  readonly translation = inject(NovelTranslationService);

  readonly novelId = input.required<number>();
  readonly count = formatCount;
  readonly filters = CHAPTER_FILTERS;
  readonly limit = CHAPTER_ROW_LIMIT;
  readonly query = signal('');
  readonly filter = signal<ChapterFilter>('all');

  readonly matching = computed(this.buildMatching.bind(this));
  readonly shown = computed(this.buildShown.bind(this));
  readonly ready = computed(this.buildReady.bind(this));
  readonly filterOptions = computed(this.buildFilterOptions.bind(this));

  get tableColumns(): DatatableColumn[] {
    return [
      { key: 'seq', label: '#', width: '64px' },
      {
        key: 'title',
        label: this.languageService.translate('common.chapters'),
        ellipsis: true,
      },
      {
        key: 'wordCount',
        label: this.languageService.translate('novel.list.col.words'),
        align: 'right',
        width: '120px',
      },
      {
        key: 'status',
        label: this.languageService.translate('common.status'),
        width: '160px',
      },
      { key: 'read', label: '', align: 'right', width: '96px' },
    ];
  }

  chapterOf(row: object): ChapterRow {
    return row as ChapterRow;
  }

  statusKey(status: TranslationStatus): LanguageKey {
    return STATUS_KEYS[status];
  }

  badgeOf(status: TranslationStatus): string {
    return STATUS_BADGES[status];
  }

  numberOf(row: object): string {
    return String(this.chapterOf(row).seq).padStart(2, '0');
  }

  statusOf(row: object): TranslationStatus {
    return this.translation.statusOf(this.novelId(), this.chapterOf(row).id);
  }

  hasTranslation(row: object): boolean {
    return this.translation.of(this.novelId()).chapters[this.chapterOf(row).id] !== undefined;
  }

  onQuery(event: Event): void {
    this.query.set(fieldValue(event));
  }

  onFilter(filter: string): void {
    this.filter.set(filter as ChapterFilter);
  }

  read(row: object): void {
    this.translation.focusPassage(this.novelId(), this.chapterOf(row).seq, null);
  }

  start(): void {
    this.dialogs.openTranslate(this.novelId());
  }

  async cancel(): Promise<void> {
    try {
      await this.translation.cancelNovel(this.novelId());
    } catch (cause) {
      const detail = toNovelError(cause).detail;
      this.toasts.show(this.languageService.translate('common.errorGeneric', { detail }), 'danger');
    }
  }

  private buildMatching(): ChapterRow[] {
    const out: ChapterRow[] = [];
    for (const row of this.novels.chaptersOf(this.novelId())) {
      if (
        matchesChapter(row, this.query()) &&
        matchesChapterFilter(this.statusOf(row), this.filter())
      ) {
        out.push(row);
      }
    }
    return out;
  }

  private buildShown(): ChapterRow[] {
    return this.matching().slice(0, CHAPTER_ROW_LIMIT);
  }

  private buildReady(): boolean {
    return this.novels.chaptersOf(this.novelId()).length > 0;
  }

  private buildFilterOptions(): PickerOption[] {
    return toPickerOptions(this.filters, this.filterLabel.bind(this));
  }

  private filterLabel(filter: ChapterFilter): string {
    return this.languageService.translate(CHAPTER_FILTER_KEYS[filter]);
  }
}
