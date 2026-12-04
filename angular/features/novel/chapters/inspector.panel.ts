import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Slider } from '@components/slider';
import { ChapterRow, toNovelError } from '@services/models/novel.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastTone } from '@shared/toast/toast.models';
import { ToastService } from '@shared/toast/toast.service';
import { fieldChecked } from '@shared/utils/dom';
import { formatCount } from '@shared/utils/format';

import { NovelChaptersService } from '../novel.chapters.service';
import { NovelKnowledgeService } from '../novel.knowledge.service';
import { ParagraphSaveResult, ReaderFlag, ReaderFont, ReaderPaper } from '../novel.models';
import { NOVEL_LANG_KEYS, READER_SIZE_RANGE } from '../novel.rules';
import { translationWords } from '../novel.translation.rules';
import { NovelTranslationService } from '../novel.translation.service';

interface DisplayOption<T> {
  value: T;
  label: LanguageKey;
}

const FONT_OPTIONS: DisplayOption<ReaderFont>[] = [
  { value: 'serif', label: 'novel.display.font.serif' },
  { value: 'sans', label: 'novel.display.font.sans' },
  { value: 'mono', label: 'common.mono' },
];

const LH_OPTIONS: DisplayOption<number>[] = [
  { value: 1.5, label: 'novel.display.lh.tight' },
  { value: 1.75, label: 'novel.display.lh.normal' },
  { value: 2, label: 'novel.display.lh.loose' },
];

const WIDTH_OPTIONS: DisplayOption<number>[] = [
  { value: 560, label: 'novel.display.width.narrow' },
  { value: 680, label: 'novel.display.lh.normal' },
  { value: 820, label: 'novel.display.width.wide' },
];

const FLAG_OPTIONS: DisplayOption<ReaderFlag>[] = [
  { value: 'nums', label: 'novel.display.nums' },
  { value: 'justify', label: 'novel.display.justify' },
  { value: 'freeze', label: 'novel.display.freeze' },
];

const PAPER_OPTIONS: DisplayOption<ReaderPaper>[] = [
  { value: 'default', label: 'common.default' },
  { value: 'sepia', label: 'novel.display.paper.sepia' },
];

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-novel-inspector-panel',
  host: { class: 'contents' },
  imports: [CoreModule, Slider],
  templateUrl: './inspector.panel.html',
})
export class NovelInspectorPanel {
  readonly reader = inject(NovelChaptersService);
  private readonly translation = inject(NovelTranslationService);
  private readonly knowledge = inject(NovelKnowledgeService);
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  readonly count = formatCount;
  readonly prefs = this.reader.prefs;
  readonly fonts = FONT_OPTIONS;
  readonly lineHeights = LH_OPTIONS;
  readonly widths = WIDTH_OPTIONS;
  readonly papers = PAPER_OPTIONS;
  readonly flags = FLAG_OPTIONS;
  readonly sizeRange = READER_SIZE_RANGE;

  isTranslated(chapter: ChapterRow): boolean {
    const target = this.reader.readerTarget(chapter.novelId);
    return this.translation.of(chapter.novelId, target).chapters[chapter.id] !== undefined;
  }

  isAnalyzed(chapter: ChapterRow): boolean {
    return this.knowledge.analysisOf(chapter.novelId, chapter.seq) !== 'none';
  }

  setFont(font: ReaderFont): void {
    this.reader.setPref('font', font);
  }

  setLineHeight(lh: number): void {
    this.reader.setPref('lh', lh);
  }

  setWidth(width: number): void {
    this.reader.setPref('width', width);
  }

  setPaper(paper: ReaderPaper): void {
    this.reader.setPref('paper', paper);
  }

  onSize(value: number): void {
    this.reader.setPref('size', value);
  }

  onFlag(flag: ReaderFlag, event: Event): void {
    this.reader.setPref(flag, fieldChecked(event));
  }

  reset(): void {
    this.reader.resetPrefs();
  }

  targetKey(chapter: ChapterRow): LanguageKey {
    return NOVEL_LANG_KEYS[this.reader.readerTarget(chapter.novelId)];
  }

  translatedWords(chapter: ChapterRow): string {
    const target = this.reader.readerTarget(chapter.novelId);
    return formatCount(
      translationWords(this.translation.of(chapter.novelId, target).chapters[chapter.id]),
    );
  }

  translatedTitle(chapter: ChapterRow): string {
    const target = this.reader.readerTarget(chapter.novelId);
    return this.translation.titleOf(chapter.novelId, chapter.id, target) ?? '';
  }

  async rename(event: Event, fallback: string): Promise<void> {
    const input = event.target as HTMLInputElement;
    await this.applyRename(input, this.reader.renameChapter(input.value), fallback);
  }

  async renameTranslation(event: Event, fallback: string): Promise<void> {
    const input = event.target as HTMLInputElement;
    await this.applyRename(input, this.reader.renameTranslation(input.value), fallback);
  }

  private async applyRename(
    input: HTMLInputElement,
    pending: Promise<ParagraphSaveResult>,
    fallback: string,
  ): Promise<void> {
    try {
      const result = await pending;
      if (result === 'empty') {
        input.value = fallback;
        this.notify(this.languageService.translate('novel.error.titleEmpty'), 'warning');
      } else if (result === 'saved') {
        this.notify(this.languageService.translate('novel.toast.chapterRenamed'), 'success');
      }
    } catch (cause) {
      const detail = toNovelError(cause).detail;
      this.notify(this.languageService.translate('common.errorGeneric', { detail }), 'danger');
    }
  }

  private notify(message: string, tone: ToastTone): void {
    this.toasts.show(message, tone);
  }
}
