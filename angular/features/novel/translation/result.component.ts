import { ChangeDetectionStrategy, Component, computed, effect, ElementRef } from '@angular/core';
import { inject, input, signal, untracked, viewChild } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { ChapterRow, ChapterTranslation, NovelSummary } from '@services/models/novel.models';
import { ParagraphRow, PassageTranslation, toNovelError } from '@services/models/novel.models';
import { TranslationWarning } from '@services/models/novel.models';
import { NovelStoreService } from '@services/novel-store.service';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { fieldChecked } from '@shared/utils/dom';

import { NovelDialogsService } from '../novel.dialogs.service';
import { ParagraphSaveResult } from '../novel.models';
import { NOVEL_LANG_KEYS } from '../novel.rules';
import { NovelService } from '../novel.service';
import { PassageState, TranslationView } from '../novel.translation.models';
import { passageState, warningReason, warningsOfPassage } from '../novel.translation.rules';
import { NovelTranslationService } from '../novel.translation.service';

const SAVE_NOTICES: Record<ParagraphSaveResult, LanguageKey | null> = {
  saved: 'novel.translation.result.saved',
  empty: 'novel.reader.empty',
  unchanged: 'novel.reader.unchanged',
  idle: null,
};

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-novel-result',
  imports: [Icon, Picker, CoreModule],
  templateUrl: './result.component.html',
  host: { 'data-testid': 'novel-translation-result', class: 'contents' },
})
export class NovelResult {
  private readonly novels = inject(NovelService);
  private readonly store = inject(NovelStoreService);
  private readonly dialogs = inject(NovelDialogsService);
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  private readonly translation = inject(NovelTranslationService);
  private token = 0;

  readonly novelId = input.required<number>();
  readonly source = signal<ParagraphRow[]>([]);
  readonly editing = signal<number | null>(null);
  readonly noteFor = signal<number | null>(null);
  readonly onlyReview = signal(false);
  readonly flash = signal<number | null>(null);
  readonly editor = viewChild<ElementRef<HTMLTextAreaElement>>('editor');
  readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  readonly noteInput = viewChild<ElementRef<HTMLInputElement>>('noteInput');

  readonly novel = computed(this.findNovel.bind(this));
  readonly targetKey = computed(this.buildTargetKey.bind(this));
  readonly view = computed(this.buildView.bind(this));
  readonly chapters = computed(this.buildChapters.bind(this));
  readonly warnedChapters = computed(this.buildWarnedChapters.bind(this));
  readonly chapterOptions = computed(this.buildChapterOptions.bind(this));
  readonly currentSeq = computed(this.buildCurrentSeq.bind(this));
  readonly chapter = computed(this.buildChapter.bind(this));
  readonly translated = computed(this.buildTranslated.bind(this));
  readonly rows = computed(this.buildRows.bind(this));

  constructor() {
    effect(this.syncSource.bind(this));
    effect(this.syncFocus.bind(this));
    effect(this.syncScroll.bind(this));
    effect(this.syncEditor.bind(this));
    effect(this.syncNote.bind(this));
  }

  passageOf(n: number): PassageTranslation | null {
    return this.translated()?.passages[n] ?? null;
  }

  stateOf(n: number): PassageState {
    const chapter = this.chapter();
    return chapter
      ? passageState(this.translation.warningsOf(this.novelId()), chapter.id, n)
      : 'ok';
  }

  warningsOf(n: number): TranslationWarning[] {
    const chapter = this.chapter();
    return chapter
      ? warningsOfPassage(this.translation.warningsOf(this.novelId()), chapter.id, n).filter(
          (warning) => warning.kind !== 'note',
        )
      : [];
  }

  reasonOf(warning: TranslationWarning): string {
    const reason = warningReason(warning, this.translation.of(this.novelId()));
    return this.languageService.translate(reason.key, reason.params);
  }

  indexOf(paragraph: ParagraphRow): number {
    return this.source().indexOf(paragraph) + 1;
  }

  prev(): void {
    this.go(this.view().seq - 1);
  }

  next(): void {
    this.go(this.view().seq + 1);
  }

  onJump(seq: string): void {
    this.go(Number(seq));
  }

  onOnly(event: Event): void {
    this.onlyReview.set(fieldChecked(event));
  }

  translateThis(): void {
    const chapter = this.chapter();
    if (chapter) {
      this.dialogs.openTranslate(this.novelId(), {
        mode: 'range',
        from: chapter.seq,
        to: chapter.seq,
        overwrite: true,
      });
    }
  }

  edit(n: number): void {
    this.editing.set(n);
  }

  cancelEdit(): void {
    this.editing.set(null);
  }

  async save(chapter: ChapterRow, n: number, text: string): Promise<void> {
    try {
      const result = await this.translation.saveParagraph(this.novelId(), chapter.id, n, text);
      this.editing.set(result === 'empty' ? n : null);
      const key = SAVE_NOTICES[result];
      if (key) {
        this.toasts.show(
          this.languageService.translate(key),
          result === 'saved' ? 'success' : 'warning',
        );
      }
    } catch (cause) {
      this.fail(cause);
    }
  }

  openNote(n: number): void {
    this.noteFor.set(n);
  }

  closeNote(): void {
    this.noteFor.set(null);
  }

  async saveNote(chapter: ChapterRow, n: number, text: string): Promise<void> {
    try {
      await this.translation.setNote(this.novelId(), chapter.id, n, text);
      this.noteFor.set(null);
    } catch (cause) {
      this.fail(cause);
    }
  }

  async dismiss(n: number): Promise<void> {
    try {
      for (const warning of this.warningsOf(n)) {
        await this.translation.dismissWarning(this.novelId(), warning.id);
      }
    } catch (cause) {
      this.fail(cause);
    }
  }

  private go(seq: number): void {
    this.editing.set(null);
    this.noteFor.set(null);
    this.translation.setSeq(this.novelId(), seq);
  }

  private fail(cause: unknown): void {
    const detail = toNovelError(cause).detail;
    this.toasts.show(this.languageService.translate('common.errorGeneric', { detail }), 'danger');
  }

  private buildTargetKey(): LanguageKey {
    return NOVEL_LANG_KEYS[this.translation.targetOf(this.novelId())];
  }

  private findNovel(): NovelSummary | null {
    return this.novels.novelById(this.novelId()) ?? null;
  }

  private buildView(): TranslationView {
    return this.translation.viewOf(this.novelId());
  }

  private buildChapters(): ChapterRow[] {
    return this.novels.chaptersOf(this.novelId());
  }

  private buildWarnedChapters(): Set<string> {
    return new Set(this.translation.warningsOf(this.novelId()).map((item) => item.chapterId));
  }

  private buildChapterOptions(): PickerOption[] {
    return this.chapters().map(this.toChapterOption.bind(this));
  }

  private toChapterOption(row: ChapterRow): PickerOption {
    const title = this.translation.titleOf(this.novelId(), row.id) ?? row.title;
    return {
      value: String(row.seq),
      label: this.languageService.translate('novel.reader.jumpOption', { n: row.seq, title }),
      tone: this.warnedChapters().has(row.id) ? 'warning' : undefined,
    };
  }

  private buildCurrentSeq(): string {
    return String(this.view().seq);
  }

  private buildChapter(): ChapterRow | null {
    return this.chapters().find((row) => row.seq === this.view().seq) ?? null;
  }

  private buildTranslated(): ChapterTranslation | null {
    const chapter = this.chapter();
    return chapter ? (this.translation.of(this.novelId()).chapters[chapter.id] ?? null) : null;
  }

  private buildRows(): ParagraphRow[] {
    const only = this.onlyReview();
    return this.source().filter((paragraph) => !only || this.stateOf(paragraph.n) === 'review');
  }

  private syncSource(): void {
    const chapter = this.chapter();
    const id = this.novelId();
    untracked(this.loadSource.bind(this, id, chapter));
  }

  private async loadSource(novelId: number, chapter: ChapterRow | null): Promise<void> {
    const token = ++this.token;
    if (!chapter) {
      this.source.set([]);
      return;
    }
    try {
      const rows = await this.store.chapterRead(novelId, chapter.id);
      if (token === this.token) {
        this.source.set(rows);
      }
    } catch {
      if (token === this.token) {
        this.source.set([]);
      }
    }
  }

  private syncFocus(): void {
    const target = this.view().focus;
    if (target !== null && this.source().length > 0) {
      untracked(this.revealPassage.bind(this, target));
    }
  }

  private revealPassage(target: number): void {
    this.translation.consumeFocus(this.novelId());
    this.editing.set(null);
    this.flash.set(target);
    setTimeout(this.scrollToPassage.bind(this, target), 0);
  }

  private scrollToPassage(target: number): void {
    document.getElementById(`ntp-${this.novelId()}-${target}`)?.scrollIntoView({ block: 'center' });
  }

  private syncScroll(): void {
    this.currentSeq();
    const scroller = untracked(this.scroller);
    if (scroller && untracked(this.view).focus === null) {
      scroller.nativeElement.scrollTop = 0;
    }
  }

  private syncEditor(): void {
    const area = this.editor();
    if (area) {
      const element = area.nativeElement;
      element.focus();
      element.setSelectionRange(element.value.length, element.value.length);
    }
  }

  private syncNote(): void {
    this.noteInput()?.nativeElement.focus();
  }
}
