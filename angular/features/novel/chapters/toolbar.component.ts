import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { ChapterRow, NovelLang, NovelSummary } from '@services/models/novel.models';
import { targetsOf } from '@services/models/novel.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { fieldValue } from '@shared/utils/dom';

import { NovelProgressFrac } from '../_components/progress-frac.component';
import { NovelChaptersService } from '../novel.chapters.service';
import { NovelKnowledgeService } from '../novel.knowledge.service';
import { ReaderLang, ReaderLayout, ReaderView } from '../novel.models';
import { NOVEL_LANG_KEYS } from '../novel.rules';
import { NovelService } from '../novel.service';
import { NovelTranslationService } from '../novel.translation.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-novel-toolbar',
  host: { class: 'contents' },
  imports: [Icon, Picker, CoreModule, NovelProgressFrac],
  templateUrl: './toolbar.component.html',
})
export class NovelToolbar {
  private readonly novels = inject(NovelService);
  private readonly translation = inject(NovelTranslationService);
  private readonly knowledge = inject(NovelKnowledgeService);
  private readonly language = inject(LanguageService);

  readonly reader = inject(NovelChaptersService);
  readonly novelId = input.required<number>();
  readonly back = output<void>();
  readonly jump = output<number>();
  readonly query = this.novels.chapterQuery;

  readonly novel = computed(this.findNovel.bind(this));
  readonly view = computed(this.buildView.bind(this));
  readonly targets = computed(this.buildTargets.bind(this));
  readonly langOptions = computed(this.buildLangOptions.bind(this));
  readonly chapterOptions = computed(this.buildChapterOptions.bind(this));
  readonly currentSeq = computed(this.buildCurrentSeq.bind(this));
  readonly reading = computed(this.buildReading.bind(this));
  readonly translated = computed(this.buildTranslated.bind(this));
  readonly parallel = computed(this.buildParallel.bind(this));
  readonly all = computed(this.buildAll.bind(this));
  readonly shown = computed(this.buildShown.bind(this));
  readonly translatedCount = computed(this.buildTranslatedCount.bind(this));
  readonly analyzedCount = computed(this.buildAnalyzedCount.bind(this));

  onLang(lang: string): void {
    this.reader.setLang(this.novelId(), lang as ReaderLang);
  }

  onQuery(event: Event): void {
    this.novels.setChapterQuery(fieldValue(event));
  }

  setLayout(layout: ReaderLayout): void {
    this.reader.setLayout(this.novelId(), layout);
  }

  onJump(seq: string): void {
    this.jump.emit(Math.floor(Number(seq)) || 1);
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

  private buildLangOptions(): PickerOption[] {
    const targets = this.targets().map(this.toLangOption.bind(this));
    if (!this.novel()) {
      return targets;
    }
    return [{ value: 'src', label: this.language.translate('common.original') }, ...targets];
  }

  private toLangOption(lang: NovelLang): PickerOption {
    const key: LanguageKey = NOVEL_LANG_KEYS[lang];
    return { value: lang, label: `${lang} · ${this.language.translate(key)}` };
  }

  private buildChapterOptions(): PickerOption[] {
    return this.reader.chapters().map(this.toChapterOption.bind(this));
  }

  private toChapterOption(chapter: ChapterRow): PickerOption {
    const title = this.reader.titleOf(this.novelId(), chapter);
    return {
      value: String(chapter.seq),
      label: this.language.translate('novel.reader.jumpOption', { n: chapter.seq, title }),
    };
  }

  private buildCurrentSeq(): string {
    return String(this.reader.seq());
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
