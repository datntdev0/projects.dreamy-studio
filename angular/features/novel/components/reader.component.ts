import { NgTemplateOutlet } from '@angular/common';
// prettier-ignore
import { afterRenderEffect, ChangeDetectionStrategy, Component, computed, effect, ElementRef, HostListener, inject, input, signal, untracked, viewChild, viewChildren } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { fieldValue } from '@shared/utils/dom';

// prettier-ignore
import { ChapterRow, NovelSummary, ParagraphRow, ReaderLayout, ReaderMode, WriteSaver, WriteState } from '../novel.models';
import { NovelReaderService } from '../novel.reader.service';
import { formatCount, NOVEL_LANG_KEYS, paragraphTexts } from '../novel.rules';
import { NovelService } from '../novel.service';
import { ChapterTranslation, PassageTranslation } from '../novel.translation.models';
import { passageState, passageTexts, translationWords } from '../novel.translation.rules';
import { NovelTranslationService } from '../novel.translation.service';
import { alignDocs } from '../novel.write.align';
import { NovelLangSwitch } from './lang-switch.component';
import { NovelWriteDoc } from './write-doc.component';

interface ReaderRow {
  index: number;
  source: ParagraphRow | null;
  passage: PassageTranslation | null;
  key: number | null;
}

const MODE_KEYS: Record<ReaderMode, LanguageKey> = {
  read: 'novel.reader.mode.read',
  write: 'novel.reader.mode.write',
};

const WRITE_STATE_KEYS: Record<WriteState, LanguageKey | null> = {
  idle: null,
  dirty: 'novel.reader.write.state.dirty',
  saving: 'novel.reader.write.state.saving',
  saved: 'novel.reader.write.state.saved',
  failed: 'novel.reader.write.state.failed',
};

function SOURCE_ROW(paragraph: ParagraphRow): ReaderRow {
  return { index: paragraph.n, source: paragraph, passage: null, key: null };
}

function BY_NUMBER(left: number, right: number): number {
  return left - right;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-novel-reader',
  imports: [NgTemplateOutlet, Icon, CoreModule, NovelLangSwitch, NovelWriteDoc],
  templateUrl: './reader.component.html',
})
export class NovelReader {
  private readonly novels = inject(NovelService);
  private readonly languageService = inject(LanguageService);
  private readonly translation = inject(NovelTranslationService);

  readonly reader = inject(NovelReaderService);
  readonly novelId = input.required<number>();
  readonly count = formatCount;
  readonly flash = signal<number | null>(null);
  readonly modes: ReaderMode[] = ['read', 'write'];
  readonly page = viewChild<ElementRef<HTMLElement>>('page');
  readonly writeDocs = viewChildren(NovelWriteDoc);

  readonly novel = computed(this.findNovel.bind(this));
  readonly langName = computed(this.buildLangName.bind(this));
  readonly targetName = computed(this.buildTargetName.bind(this));
  readonly parallel = computed(this.buildParallel.bind(this));
  readonly showTranslation = computed(this.buildShowTranslation.bind(this));
  readonly chapterTranslation = computed(this.buildChapterTranslation.bind(this));
  readonly rows = computed(this.buildRows.bind(this));
  readonly layoutOn = computed(this.buildLayoutOn.bind(this));
  readonly heading = computed(this.buildHeading.bind(this));
  readonly label = computed(this.buildLabel.bind(this));
  readonly writeStateKey = computed(this.buildWriteStateKey.bind(this));
  readonly metaWords = computed(this.buildMetaWords.bind(this));
  readonly sourceTexts = computed(this.buildSourceTexts.bind(this));
  readonly translationTexts = computed(this.buildTranslationTexts.bind(this));
  readonly sourceKey = computed(this.buildSourceKey.bind(this));
  readonly translationKey = computed(this.buildTranslationKey.bind(this));
  readonly sourceSaver = computed(this.buildSourceSaver.bind(this));
  readonly translationSaver = computed(this.buildTranslationSaver.bind(this));

  constructor() {
    effect(this.syncFocus.bind(this));
    effect(this.syncScroll.bind(this));
    afterRenderEffect(this.alignAfterRender.bind(this));
  }

  @HostListener('window:resize')
  align(): void {
    const docs = this.writeDocs();
    const left = docs[0]?.element();
    const right = docs[1]?.element();
    if (this.parallel() && left && right) {
      alignDocs(left, right);
    }
  }

  async back(): Promise<void> {
    await this.flushWriting();
    this.reader.backToChapters(this.novelId());
  }

  async prev(): Promise<void> {
    await this.flushWriting();
    this.flash.set(null);
    await this.reader.prev();
  }

  async next(): Promise<void> {
    await this.flushWriting();
    this.flash.set(null);
    await this.reader.next();
  }

  async onJump(event: Event): Promise<void> {
    const value = Number(fieldValue(event));
    await this.flushWriting();
    this.flash.set(null);
    await this.reader.gotoChapter(Math.floor(value) || 1);
  }

  setLayout(layout: ReaderLayout): void {
    this.reader.setLayout(this.novelId(), layout);
  }

  titleOf(chapter: ChapterRow): string {
    return this.reader.titleOf(this.novelId(), chapter);
  }

  isReview(n: number | null): boolean {
    const chapter = this.reader.current();
    if (n === null) {
      return false;
    }
    const warnings = this.translation.of(
      this.novelId(),
      this.reader.readerTarget(this.novelId()),
    ).warnings;
    return chapter ? passageState(warnings, chapter.id, n) === 'review' : false;
  }

  async setMode(mode: ReaderMode): Promise<void> {
    await this.flushWriting();
    this.reader.setMode(mode);
  }

  modeKey(mode: ReaderMode): LanguageKey {
    return MODE_KEYS[mode];
  }

  private alignAfterRender(): void {
    this.reader.prefs();
    this.reader.writing();
    this.parallel();
    this.writeDocs();
    untracked(this.align.bind(this));
  }

  private async flushWriting(): Promise<void> {
    await Promise.all(this.writeDocs().map(this.flushDoc.bind(this)));
  }

  private flushDoc(doc: NovelWriteDoc): Promise<void> {
    return doc.flush();
  }

  private buildMetaWords(): string {
    const source = this.reader.current()?.wordCount ?? 0;
    const translated = translationWords(this.chapterTranslation());
    if (this.parallel()) {
      return `${formatCount(source)} / ${formatCount(translated)}`;
    }
    return formatCount(this.showTranslation() ? translated : source);
  }

  private buildSourceTexts(): string[] {
    return paragraphTexts(this.reader.paragraphs());
  }

  private buildTranslationTexts(): string[] {
    return passageTexts(this.chapterTranslation());
  }

  private buildSourceKey(): string {
    return `src:${this.reader.current()?.id ?? ''}`;
  }

  private buildTranslationKey(): string {
    return `${this.reader.readerTarget(this.novelId())}:${this.reader.current()?.id ?? ''}`;
  }

  private buildSourceSaver(): WriteSaver | null {
    const chapter = this.reader.current();
    return chapter ? this.reader.saveChapter.bind(this.reader, chapter.novelId, chapter.id) : null;
  }

  private buildTranslationSaver(): WriteSaver | null {
    const chapter = this.reader.current();
    const target = this.reader.readerTarget(this.novelId());
    return chapter
      ? this.reader.saveTranslation.bind(this.reader, chapter.novelId, chapter.id, target)
      : null;
  }

  private buildWriteStateKey(): LanguageKey | null {
    return this.reader.writing() ? WRITE_STATE_KEYS[this.reader.writeState()] : null;
  }

  private findNovel(): NovelSummary | null {
    return this.novels.novelById(this.novelId()) ?? null;
  }

  private buildLangName(): string {
    const novel = this.novel();
    return novel ? this.languageService.translate(`novel.lang.${novel.lang}`) : '';
  }

  private buildTargetName(): string {
    return this.languageService.translate(
      NOVEL_LANG_KEYS[this.reader.readerTarget(this.novelId())],
    );
  }

  private buildParallel(): boolean {
    return this.reader.view().layout === 'parallel';
  }

  private buildShowTranslation(): boolean {
    return this.parallel() || this.reader.view().lang !== 'src';
  }

  private buildChapterTranslation(): ChapterTranslation | null {
    const chapter = this.reader.current();
    return chapter
      ? (this.translation.of(this.novelId(), this.reader.readerTarget(this.novelId())).chapters[
          chapter.id
        ] ?? null)
      : null;
  }

  private buildLayoutOn(): boolean {
    return this.reader.view().lang !== 'src';
  }

  private buildRows(): ReaderRow[] {
    const source = this.reader.paragraphs();
    if (!this.showTranslation()) {
      return source.map(SOURCE_ROW);
    }
    const passages = this.chapterTranslation()?.passages ?? {};
    const keys = Object.keys(passages).map(Number).sort(BY_NUMBER);
    const rows: ReaderRow[] = [];
    for (let index = 0; index < Math.max(source.length, keys.length); index += 1) {
      const key = keys[index];
      rows.push({
        index: index + 1,
        source: source[index] ?? null,
        passage: key === undefined ? null : passages[key],
        key: key ?? null,
      });
    }
    return rows;
  }

  private buildHeading(): string {
    const chapter = this.reader.current();
    if (!chapter) {
      return '';
    }
    return this.titleOf(chapter);
  }

  private buildLabel(): string {
    if (this.parallel()) {
      return `${this.langName()} ⇄ ${this.targetName()}`;
    }
    return this.showTranslation()
      ? this.languageService.translate('novel.reader.langLabel.translated', {
          lang: this.targetName(),
        })
      : this.langName();
  }

  private syncFocus(): void {
    const target = this.reader.focus();
    const ready = this.reader.paragraphs().length > 0 && !this.reader.loading();
    if (target !== null && ready) {
      untracked(this.revealParagraph.bind(this, target));
    }
  }

  private revealParagraph(target: number): void {
    this.reader.consumeFocus();
    this.flash.set(target);
    setTimeout(this.scrollToParagraph.bind(this, target), 0);
  }

  private scrollToParagraph(target: number): void {
    document.getElementById(`rp-${target}`)?.scrollIntoView({ block: 'center' });
  }

  private syncScroll(): void {
    this.reader.seq();
    const page = untracked(this.page);
    if (page && untracked(this.reader.focus) === null) {
      page.nativeElement.scrollTop = 0;
    }
  }
}
