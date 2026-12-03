import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { OnDestroy } from '@angular/core';
import { ChapterMatch, NovelLang, SearchHit } from '@services/models/novel.models';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { fieldValue } from '@shared/utils/dom';

import { ReaderLang, SearchFilter, SearchSnippet, SearchState } from '../novel.models';
import { VersionMatch } from '../novel.models';
import { NOVEL_LANG_KEYS } from '../novel.rules';
import { MAX_SEARCH_HITS, searchSnippet, totalMatches } from '../novel.search.rules';
import { NovelSearchService } from '../novel.search.service';
import { NovelService } from '../novel.service';

const SEARCH_DELAY_MS = 250;

interface FilterOption {
  value: SearchFilter;
  label: string;
  count: number;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-novel-search-panel',
  host: { 'data-testid': 'novel-search-panel' },
  imports: [CoreModule, NgTemplateOutlet],
  templateUrl: './search.panel.html',
})
export class NovelSearchPanel implements OnDestroy {
  private readonly search = inject(NovelSearchService);
  private readonly novels = inject(NovelService);
  private readonly languageService = inject(LanguageService);
  private timer: ReturnType<typeof setTimeout> | null = null;

  readonly novelId = input.required<number>();
  readonly state = computed(this.buildState.bind(this));
  readonly filters = computed(this.buildFilters.bind(this));
  readonly visible = computed(this.buildVisible.bind(this));
  readonly total = computed(this.buildTotal.bind(this));
  readonly chapterCount = computed(this.buildChapterCount.bind(this));
  readonly limited = computed(this.buildLimited.bind(this));
  readonly maxHits = MAX_SEARCH_HITS;

  onQuery(event: Event): void {
    this.cancelTimer();
    this.timer = setTimeout(this.run.bind(this, fieldValue(event)), SEARCH_DELAY_MS);
  }

  onSubmit(event: Event): void {
    this.cancelTimer();
    this.run(fieldValue(event));
  }

  clear(): void {
    this.cancelTimer();
    this.search.clear(this.novelId());
  }

  setFilter(filter: SearchFilter): void {
    this.search.setFilter(this.novelId(), filter);
  }

  versionLabel(version: ReaderLang): string {
    if (version === 'src') {
      const lang = this.novels.novelById(this.novelId())?.lang;
      return lang
        ? this.languageService.translate('novel.reader.lang.original', {
            lang: this.langName(lang),
          })
        : this.languageService.translate('novel.reader.lang.source');
    }
    return this.languageService.translate('novel.reader.lang.translation', {
      lang: this.langName(version),
    });
  }

  snippet(text: string): SearchSnippet {
    return searchSnippet(text, this.state().query);
  }

  async open(version: ReaderLang, chapter: ChapterMatch, hit: SearchHit | null): Promise<void> {
    await this.search.open(this.novelId(), version, chapter.seq, hit?.n ?? null);
  }

  ngOnDestroy(): void {
    this.cancelTimer();
  }

  private run(query: string): void {
    this.timer = null;
    void this.search.search(this.novelId(), query);
  }

  private cancelTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private langName(lang: NovelLang): string {
    return this.languageService.translate(NOVEL_LANG_KEYS[lang]);
  }

  private buildState(): SearchState {
    return this.search.stateOf(this.novelId());
  }

  private buildFilters(): FilterOption[] {
    const results = this.state().results;
    const options: FilterOption[] = [
      {
        value: 'all',
        label: this.languageService.translate('novel.search.filter.all'),
        count: totalMatches(results),
      },
    ];
    for (const row of results) {
      options.push({ value: row.version, label: this.filterLabel(row.version), count: row.count });
    }
    return options;
  }

  private filterLabel(version: ReaderLang): string {
    return version === 'src' ? this.languageService.translate('novel.reader.lang.source') : version;
  }

  private buildVisible(): VersionMatch[] {
    const { filter, results } = this.state();
    return results.filter((row) => row.count > 0 && (filter === 'all' || row.version === filter));
  }

  private buildTotal(): number {
    return totalMatches(this.visible());
  }

  private buildChapterCount(): number {
    return this.visible().reduce((sum, row) => sum + row.chapters.length, 0);
  }

  private buildLimited(): boolean {
    return this.state().results.some((row) => this.hitCount(row) >= MAX_SEARCH_HITS);
  }

  private hitCount(row: VersionMatch): number {
    return row.chapters.reduce((sum, chapter) => sum + chapter.hits.length, 0);
  }
}
