import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { fieldValue } from '@shared/utils/dom';

import { NovelProgressFrac } from '../components/progress-frac.component';
import { NovelKnowledgeService } from '../novel.knowledge.service';
// prettier-ignore
import { ChapterRow, NovelLang, NovelSummary, ReaderLang, ReaderLayout, ReaderView } from '../novel.models';
import { NOVEL_LANG_KEYS } from '../novel.rules';
import { NovelService } from '../novel.service';
import { targetsOf } from '../novel.translation.rules';
import { NovelTranslationService } from '../novel.translation.service';
import { NovelChaptersService } from './novel.chapters.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-novel-toolbar',
  imports: [Icon, CoreModule, NovelProgressFrac],
  templateUrl: './toolbar.component.html',
})
export class NovelToolbar {
  private readonly novels = inject(NovelService);
  private readonly translation = inject(NovelTranslationService);
  private readonly knowledge = inject(NovelKnowledgeService);

  readonly reader = inject(NovelChaptersService);
  readonly novelId = input.required<number>();
  readonly back = output<void>();
  readonly jump = output<number>();
  readonly query = this.novels.chapterQuery;

  readonly novel = computed(this.findNovel.bind(this));
  readonly view = computed(this.buildView.bind(this));
  readonly targets = computed(this.buildTargets.bind(this));
  readonly reading = computed(this.buildReading.bind(this));
  readonly translated = computed(this.buildTranslated.bind(this));
  readonly parallel = computed(this.buildParallel.bind(this));
  readonly all = computed(this.buildAll.bind(this));
  readonly shown = computed(this.buildShown.bind(this));
  readonly translatedCount = computed(this.buildTranslatedCount.bind(this));
  readonly analyzedCount = computed(this.buildAnalyzedCount.bind(this));

  nameKey(lang: NovelLang): LanguageKey {
    return NOVEL_LANG_KEYS[lang];
  }

  titleOf(chapter: ChapterRow): string {
    return this.reader.titleOf(this.novelId(), chapter);
  }

  onLang(event: Event): void {
    this.reader.setLang(this.novelId(), fieldValue(event) as ReaderLang);
  }

  onQuery(event: Event): void {
    this.novels.setChapterQuery(fieldValue(event));
  }

  setLayout(layout: ReaderLayout): void {
    this.reader.setLayout(this.novelId(), layout);
  }

  onJump(event: Event): void {
    this.jump.emit(Math.floor(Number(fieldValue(event))) || 1);
  }

  prev(): void {
    this.jump.emit(this.reader.seq() - 1);
  }

  next(): void {
    this.jump.emit(this.reader.seq() + 1);
  }

  private findNovel(): NovelSummary | null {
    return this.novels.novelById(this.novelId()) ?? null;
  }

  private buildView(): ReaderView {
    return this.reader.viewOf(this.novelId());
  }

  private buildTargets(): NovelLang[] {
    return targetsOf(this.novel()?.lang);
  }

  private buildReading(): boolean {
    return (
      this.reader.screenOf(this.novelId()) === 'reading' && this.reader.novelId() === this.novelId()
    );
  }

  private buildTranslated(): boolean {
    return this.view().lang !== 'src';
  }

  private buildParallel(): boolean {
    return this.view().layout === 'parallel';
  }

  private buildAll(): ChapterRow[] {
    return this.novels.chaptersOf(this.novelId());
  }

  private buildShown(): number {
    return this.reader.filterChapters(this.novelId()).length;
  }

  private buildTranslatedCount(): number {
    const target = this.reader.readerTarget(this.novelId());
    return Object.keys(this.translation.of(this.novelId(), target).chapters).length;
  }

  private buildAnalyzedCount(): number {
    return this.knowledge.analyzedSeqCountOf(
      this.novelId(),
      this.all().map((row) => row.seq),
    );
  }
}
