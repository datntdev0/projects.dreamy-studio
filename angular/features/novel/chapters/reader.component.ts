import { NgTemplateOutlet } from '@angular/common';
import { afterRenderEffect, ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { effect, ElementRef, HostListener, inject, input, OnDestroy, signal } from '@angular/core';
import { untracked, viewChild, viewChildren } from '@angular/core';
import { Icon } from '@components/icon';
import { ChapterRow, ChapterTranslation, NovelSummary } from '@services/models/novel.models';
import { ParagraphRow, PassageTranslation } from '@services/models/novel.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { formatCount } from '@shared/utils/format';

import { NovelChaptersService } from '../novel.chapters.service';
import { ReaderMode, WriteFlusher, WriteSaver, WriteState } from '../novel.models';
import { NOVEL_LANG_KEYS, paragraphTexts } from '../novel.rules';
import { NovelService } from '../novel.service';
import { passageState, passageTexts, translationWords } from '../novel.translation.rules';
import { NovelTranslationService } from '../novel.translation.service';
import { NovelWriter } from './writer.component';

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

function blocksOf(writer: HTMLElement): HTMLElement[] {
  return Array.from(writer.children) as HTMLElement[];
}

function clearHeight(block: HTMLElement): void {
  block.style.minHeight = '';
}

function alignWriters(left: HTMLElement, right: HTMLElement): void {
  const leftBlocks = blocksOf(left);
  const rightBlocks = blocksOf(right);
  leftBlocks.forEach(clearHeight);
  rightBlocks.forEach(clearHeight);
  const count = Math.min(leftBlocks.length, rightBlocks.length);
  const heights: number[] = [];
  for (let index = 0; index < count; index += 1) {
    heights.push(Math.max(leftBlocks[index].offsetHeight, rightBlocks[index].offsetHeight));
  }
  for (let index = 0; index < count; index += 1) {
    leftBlocks[index].style.minHeight = `${heights[index]}px`;
    rightBlocks[index].style.minHeight = `${heights[index]}px`;
  }
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-novel-reader',
  host: { class: 'contents' },
  imports: [NgTemplateOutlet, Icon, CoreModule, NovelWriter],
  templateUrl: './reader.component.html',
})
export class NovelReader implements OnDestroy {
  private readonly novels = inject(NovelService);
  private readonly languageService = inject(LanguageService);
  private readonly translation = inject(NovelTranslationService);
  private readonly flusher: WriteFlusher = this.flushWriting.bind(this);

  readonly reader = inject(NovelChaptersService);
  readonly novelId = input.required<number>();
  readonly count = formatCount;
  readonly flash = signal<number | null>(null);
  readonly modes: ReaderMode[] = ['read', 'write'];
  readonly page = viewChild<ElementRef<HTMLElement>>('page');
  readonly writers = viewChildren(NovelWriter);

  readonly novel = computed(this.findNovel.bind(this));
  readonly langName = computed(this.buildLangName.bind(this));
  readonly targetName = computed(this.buildTargetName.bind(this));
  readonly parallel = computed(this.buildParallel.bind(this));
  readonly showTranslation = computed(this.buildShowTranslation.bind(this));
  readonly chapterTranslation = computed(this.buildChapterTranslation.bind(this));
  readonly rows = computed(this.buildRows.bind(this));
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
    this.reader.attachWriting(this.flusher);
  }

  ngOnDestroy(): void {
    this.reader.detachWriting(this.flusher);
  }

  @HostListener('window:resize')
  align(): void {
    const writers = this.writers();
    const left = writers[0]?.element();
    const right = writers[1]?.element();
    if (this.parallel() && left && right) {
      alignWriters(left, right);
    }
  }

  async goto(seq: number): Promise<void> {
    await this.flushWriting();
    this.flash.set(null);
    await this.reader.gotoChapter(seq);
  }

  async next(): Promise<void> {
    await this.goto(this.reader.seq() + 1);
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
    this.writers();
    untracked(this.align.bind(this));
  }

  async flushWriting(): Promise<void> {
    await Promise.all(this.writers().map(this.flushWriter.bind(this)));
  }

  private flushWriter(writer: NovelWriter): Promise<void> {
    return writer.flush();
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
      ? this.languageService.translate('novel.knowledge.lang.tr', {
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
