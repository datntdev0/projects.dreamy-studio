import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { WorkspaceContextService } from '@services/workspace-context.service';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

// prettier-ignore
import { ChapterRow, NovelError, NovelScreen, ParagraphRow, ParagraphSaveResult, ReaderLang, ReaderLayout, ReaderMode, ReaderPrefs, ReaderView, TargetLang, WriteState } from './novel.models';
// prettier-ignore
import { clampSeq, matchesChapter, paragraphTexts, READER_PREF_DEFAULT, readerPageStyle, sameTexts, sanitizePrefs, toNovelError } from './novel.rules';
import { NovelService } from './novel.service';
import { passageTexts, targetsOf } from './novel.translation.rules';
import { NovelTranslationService } from './novel.translation.service';

const PREFS_STORAGE_KEY = 'ds.rd.prefs';

const DEFAULT_VIEW: ReaderView = { lang: 'src', layout: 'single' };

function readPrefs(): ReaderPrefs {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    return sanitizePrefs(raw === null ? null : JSON.parse(raw));
  } catch {
    return { ...READER_PREF_DEFAULT };
  }
}

function storePrefs(prefs: ReaderPrefs): void {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    return;
  }
}

function findChapter(rows: ChapterRow[], seq: number): ChapterRow | null {
  for (const row of rows) {
    if (row.seq === seq) {
      return row;
    }
  }
  return null;
}

@Injectable({ providedIn: 'root' })
export class NovelChaptersService {
  private readonly ipc = inject(DesktopIpcService);
  private readonly novels = inject(NovelService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly translation = inject(NovelTranslationService);
  private readonly views = signal<Record<number, ReaderView>>({});
  private readonly screens = signal<Record<number, NovelScreen>>({});
  private token = 0;
  private workspacePath: string | null | undefined = undefined;

  readonly novelId = signal<number | null>(null);
  readonly seq = signal(1);
  readonly mode = signal<ReaderMode>('read');
  readonly focus = signal<number | null>(null);
  readonly paragraphs = signal<ParagraphRow[]>([]);
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly writeState = signal<WriteState>('idle');
  readonly error = signal<NovelError | null>(null);
  readonly prefs = signal<ReaderPrefs>(readPrefs());

  readonly chapters = computed(this.buildChapters.bind(this));
  readonly total = computed(this.buildTotal.bind(this));
  readonly current = computed(this.buildCurrent.bind(this));
  readonly nextChapter = computed(this.buildNextChapter.bind(this));
  readonly hasPrev = computed(this.buildHasPrev.bind(this));
  readonly hasNext = computed(this.buildHasNext.bind(this));
  readonly view = computed(this.buildView.bind(this));
  readonly showSource = computed(this.buildShowSource.bind(this));
  readonly writing = computed(this.buildWriting.bind(this));
  readonly pageStyle = computed(this.buildPageStyle.bind(this));

  constructor() {
    effect(this.syncWorkspace.bind(this));
  }

  screenOf(novelId: number): NovelScreen {
    return this.screens()[novelId] ?? 'chapters';
  }

  viewOf(novelId: number): ReaderView {
    return this.views()[novelId] ?? DEFAULT_VIEW;
  }

  setLang(novelId: number, lang: ReaderLang): void {
    this.patchView(novelId, { lang });
  }

  setLayout(novelId: number, layout: ReaderLayout): void {
    this.patchView(novelId, { layout });
  }

  titleOf(novelId: number, chapter: ChapterRow): string {
    if (this.viewOf(novelId).lang === 'src') {
      return chapter.title;
    }
    return (
      this.translation.titleOf(novelId, chapter.id, this.readerTarget(novelId)) ?? chapter.title
    );
  }

  filterChapters(novelId: number): ChapterRow[] {
    const query = this.novels.chapterQuery();
    const translated = this.viewOf(novelId).lang !== 'src';
    const out: ChapterRow[] = [];
    for (const row of this.novels.chaptersOf(novelId)) {
      if (
        matchesChapter(row, query) ||
        (translated && matchesChapter({ ...row, title: this.titleOf(novelId, row) }, query))
      ) {
        out.push(row);
      }
    }
    return out;
  }

  readerTarget(novelId: number): TargetLang {
    const lang = this.viewOf(novelId).lang;
    return lang === 'src' ? (targetsOf(this.novels.novelById(novelId)?.lang)[0] ?? 'VI') : lang;
  }

  async openNovel(novelId: number): Promise<void> {
    this.activate(novelId);
    this.setScreen(novelId, 'chapters');
    await this.novels.loadChapters(novelId);
  }

  async openReader(novelId: number, seq = 1, paragraph?: number): Promise<void> {
    const token = this.activate(novelId);
    this.setScreen(novelId, 'reading');
    this.focus.set(paragraph ?? null);
    const rows = await this.novels.loadChapters(novelId);
    if (token === this.token) {
      await this.showChapter(novelId, seq, rows.length);
    }
  }

  backToChapters(novelId: number): void {
    this.setScreen(novelId, 'chapters');
  }

  async gotoChapter(seq: number): Promise<void> {
    const novelId = this.novelId();
    if (novelId !== null) {
      this.focus.set(null);
      await this.showChapter(novelId, seq, this.total());
    }
  }

  setMode(mode: ReaderMode): void {
    this.mode.set(mode);
    this.writeState.set('idle');
  }

  async renameChapter(title: string): Promise<ParagraphSaveResult> {
    const novelId = this.novelId();
    const chapter = this.current();
    const value = title.trim();
    if (novelId === null || chapter === null) {
      return 'idle';
    }
    if (!value) {
      return 'empty';
    }
    if (value === chapter.title) {
      return 'unchanged';
    }
    const row = await this.ipc.invoke<ChapterRow>('novel_chapter_rename', {
      novelId,
      chapterId: chapter.id,
      title: value,
    });
    this.novels.applyChapterUpdate(row);
    return 'saved';
  }

  addChapter(novelId: number, title: string, afterSeq: number | null): Promise<ChapterRow> {
    return this.novels.addChapter(novelId, title, afterSeq);
  }

  async moveChapter(novelId: number, chapterId: string, toSeq: number): Promise<void> {
    await this.novels.moveChapter(novelId, chapterId, toSeq);
  }

  async deleteChapter(novelId: number, chapterId: string): Promise<void> {
    const rows = await this.novels.deleteChapter(novelId, chapterId);
    if (this.novelId() === novelId) {
      await this.syncOpenChapter(novelId, rows.length);
    }
  }

  async invalidate(novelId: number, chapterId: string): Promise<void> {
    if (this.novelId() === novelId && this.current()?.id === chapterId) {
      await this.readParagraphs(novelId, chapterId);
    }
  }

  consumeFocus(): number | null {
    const target = this.focus();
    this.focus.set(null);
    return target;
  }

  async saveChapter(
    novelId: number,
    chapterId: string,
    texts: string[],
  ): Promise<ParagraphSaveResult> {
    if (this.isOpen(chapterId) && sameTexts(texts, paragraphTexts(this.paragraphs()))) {
      return 'unchanged';
    }
    this.saving.set(true);
    try {
      const row = await this.ipc.invoke<ChapterRow>('novel_chapter_write', {
        novelId,
        chapterId,
        text: texts.join('\n'),
      });
      this.novels.applyChapterUpdate(row);
      if (this.isOpen(chapterId)) {
        await this.reloadQuietly(novelId, chapterId);
      }
    } finally {
      this.saving.set(false);
    }
    return 'saved';
  }

  async saveTranslation(
    novelId: number,
    chapterId: string,
    target: TargetLang,
    texts: string[],
  ): Promise<ParagraphSaveResult> {
    const current = this.translation.of(novelId, target).chapters[chapterId] ?? null;
    if (sameTexts(texts, passageTexts(current))) {
      return 'unchanged';
    }
    await this.translation.writeChapter(novelId, target, chapterId, { paragraphs: texts });
    return 'saved';
  }

  async renameTranslation(title: string): Promise<ParagraphSaveResult> {
    const novelId = this.novelId();
    const chapter = this.current();
    const value = title.trim();
    if (novelId === null || chapter === null) {
      return 'idle';
    }
    if (!value) {
      return 'empty';
    }
    const target = this.readerTarget(novelId);
    if (this.translation.of(novelId, target).chapters[chapter.id] === undefined) {
      return 'idle';
    }
    if (value === this.translation.titleOf(novelId, chapter.id, target)) {
      return 'unchanged';
    }
    await this.translation.writeChapter(novelId, target, chapter.id, { title: value });
    return 'saved';
  }

  setPref<K extends keyof ReaderPrefs>(key: K, value: ReaderPrefs[K]): void {
    this.prefs.set({ ...this.prefs(), [key]: value });
    storePrefs(this.prefs());
  }

  resetPrefs(): void {
    this.prefs.set({ ...READER_PREF_DEFAULT });
    storePrefs(this.prefs());
  }

  closeNovels(ids: number[]): void {
    const open = this.novelId();
    if (open !== null && ids.includes(open)) {
      this.clearOpen();
    }
    const screens = { ...this.screens() };
    const views = { ...this.views() };
    for (const id of ids) {
      delete screens[id];
      delete views[id];
    }
    this.screens.set(screens);
    this.views.set(views);
  }

  release(novelId: number): void {
    if (this.novelId() === novelId) {
      this.clearOpen();
    }
  }

  reset(): void {
    this.clearOpen();
    this.screens.set({});
    this.views.set({});
    this.mode.set('read');
  }

  private patchView(novelId: number, patch: Partial<ReaderView>): void {
    const next = { ...this.viewOf(novelId), ...patch };
    if (next.lang === 'src') {
      next.layout = 'single';
    }
    this.views.set({ ...this.views(), [novelId]: next });
    if (next.lang !== 'src' || next.layout === 'parallel') {
      void this.translation.ensure(novelId, this.readerTarget(novelId));
    }
  }

  private activate(novelId: number): number {
    this.token += 1;
    if (this.novelId() !== novelId) {
      this.paragraphs.set([]);
      this.error.set(null);
    }
    this.novelId.set(novelId);
    return this.token;
  }

  private clearOpen(): void {
    this.token += 1;
    this.novelId.set(null);
    this.seq.set(1);
    this.focus.set(null);
    this.paragraphs.set([]);
    this.loading.set(false);
    this.saving.set(false);
    this.error.set(null);
  }

  private setScreen(novelId: number, screen: NovelScreen): void {
    this.screens.set({ ...this.screens(), [novelId]: screen });
  }

  private async showChapter(novelId: number, seq: number, total: number): Promise<void> {
    const next = clampSeq(seq, total);
    this.seq.set(next);
    const chapter = findChapter(this.novels.chaptersOf(novelId), next);
    if (chapter) {
      await this.readParagraphs(novelId, chapter.id);
      return;
    }
    this.paragraphs.set([]);
  }

  private async readParagraphs(novelId: number, chapterId: string): Promise<void> {
    const token = ++this.token;
    this.loading.set(true);
    this.error.set(null);
    try {
      const rows = await this.ipc.invoke<ParagraphRow[]>('novel_chapter_read', {
        novelId,
        chapterId,
      });
      if (token === this.token) {
        this.paragraphs.set(rows);
      }
    } catch (cause) {
      if (token === this.token) {
        this.paragraphs.set([]);
        this.error.set(toNovelError(cause));
      }
    } finally {
      if (token === this.token) {
        this.loading.set(false);
      }
    }
  }

  private async syncOpenChapter(novelId: number, total: number): Promise<void> {
    if (total === 0) {
      this.setScreen(novelId, 'chapters');
      this.paragraphs.set([]);
      return;
    }
    if (this.screenOf(novelId) === 'reading') {
      await this.showChapter(novelId, this.seq(), total);
    }
  }

  private isOpen(chapterId: string): boolean {
    return this.current()?.id === chapterId && !this.loading();
  }

  private async reloadQuietly(novelId: number, chapterId: string): Promise<void> {
    const token = this.token;
    const rows = await this.ipc.invoke<ParagraphRow[]>('novel_chapter_read', {
      novelId,
      chapterId,
    });
    if (token === this.token) {
      this.paragraphs.set(rows);
    }
  }

  private syncWorkspace(): void {
    const path = this.workspace.current()?.path ?? null;
    untracked(this.applyWorkspace.bind(this, path));
  }

  private applyWorkspace(path: string | null): void {
    if (path !== this.workspacePath) {
      this.workspacePath = path;
      this.reset();
    }
  }

  private buildChapters(): ChapterRow[] {
    const novelId = this.novelId();
    return novelId === null ? [] : this.novels.chaptersOf(novelId);
  }

  private buildTotal(): number {
    return this.chapters().length;
  }

  private buildCurrent(): ChapterRow | null {
    return findChapter(this.chapters(), this.seq());
  }

  private buildNextChapter(): ChapterRow | null {
    return findChapter(this.chapters(), this.seq() + 1);
  }

  private buildHasPrev(): boolean {
    return this.seq() > 1;
  }

  private buildHasNext(): boolean {
    return this.seq() < this.total();
  }

  private buildView(): ReaderView {
    const novelId = this.novelId();
    return novelId === null ? DEFAULT_VIEW : this.viewOf(novelId);
  }

  private buildShowSource(): boolean {
    return this.view().lang === 'src';
  }

  private buildWriting(): boolean {
    return this.mode() === 'write' && this.current() !== null && !this.loading();
  }

  private buildPageStyle(): string {
    return readerPageStyle(this.prefs());
  }
}
