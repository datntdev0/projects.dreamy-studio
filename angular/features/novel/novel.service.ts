import { computed, inject, Injectable, signal } from '@angular/core';
import { ChapterRow, NovelInput, NovelLang, NovelPatch } from '@services/models/novel.models';
import { NovelSummary } from '@services/models/novel.models';
import { NovelContextService } from '@services/novel-context.service';
import { watchWorkspacePath, WorkspaceContextService } from '@services/workspace-context.service';
import { readStored, writeStored } from '@shared/utils/storage';

import { LangCount, NovelFilters, NovelViewMode, TagAddResult, TagCount } from './novel.models';
import { checkTag, filterNovels, isDuplicateTitle, langCounts, normTag } from './novel.rules';
import { pruneLangs, pruneTags, tagCounts, toggled, withoutTag } from './novel.rules';

const VIEW_STORAGE_KEY = 'ds.nm.view';

function readViewMode(): NovelViewMode {
  return readStored(VIEW_STORAGE_KEY) === 'list' ? 'list' : 'grid';
}

@Injectable({ providedIn: 'root' })
export class NovelService {
  private readonly context = inject(NovelContextService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly rawTags = signal<string[]>([]);
  private readonly rawLangs = signal<NovelLang[]>([]);

  readonly novels = this.context.novels;
  readonly loaded = this.context.loaded;
  readonly loading = this.context.loading;
  readonly error = this.context.error;
  readonly byId = this.context.byId;
  readonly selectedId = this.context.selectedId;
  readonly totals = this.context.totals;
  readonly recent = this.context.recent;
  readonly view = signal<NovelViewMode>(readViewMode());
  readonly query = signal('');
  readonly chapterQuery = signal('');
  readonly collapsedIds = signal<number[]>([]);
  readonly allTags = computed(this.buildTagCounts.bind(this));
  readonly langCounts = computed(this.buildLangCounts.bind(this));
  readonly filters = computed(this.buildFilters.bind(this));
  readonly filterActive = computed(this.buildFilterActive.bind(this));
  readonly visible = computed(this.buildVisible.bind(this));
  readonly isEmpty = computed(this.buildIsEmpty.bind(this));

  constructor() {
    watchWorkspacePath(this.workspace.current, this.resetView.bind(this));
  }

  load(): Promise<void> {
    return this.context.load();
  }

  ensureLoaded(): Promise<void> {
    return this.context.ensureLoaded();
  }

  novelById(id: number): NovelSummary | undefined {
    return this.context.novelById(id);
  }

  create(input: NovelInput): Promise<NovelSummary> {
    return this.context.create(input);
  }

  update(id: number, patch: NovelPatch): Promise<NovelSummary> {
    return this.context.update(id, patch);
  }

  remove(ids: number[]): Promise<number> {
    return this.context.remove(ids);
  }

  packageImport(path: string, meta: NovelInput): Promise<NovelSummary> {
    return this.context.packageImport(path, meta);
  }

  async addTag(id: number, raw: string): Promise<TagAddResult> {
    const novel = this.novelById(id);
    if (!novel) {
      return 'missing';
    }
    const tag = normTag(raw);
    const check = checkTag(novel.tags, tag);
    if (check !== 'ok') {
      return check;
    }
    await this.update(id, { tags: [...novel.tags, tag] });
    return 'added';
  }

  async removeTag(id: number, tag: string): Promise<void> {
    const novel = this.novelById(id);
    if (novel) {
      await this.update(id, { tags: withoutTag(novel.tags, tag) });
    }
  }

  isDuplicateTitle(title: string): boolean {
    return isDuplicateTitle(this.novels(), title);
  }

  coverUrl(novel: NovelSummary): string | null {
    return this.context.coverUrl(novel);
  }

  ensureCover(novel: NovelSummary): void {
    this.context.ensureCover(novel);
  }

  setCover(id: number, dataUrl: string): Promise<NovelSummary> {
    return this.context.setCover(id, dataUrl);
  }

  clearCover(id: number): Promise<NovelSummary> {
    return this.context.clearCover(id);
  }

  chaptersOf(novelId: number): ChapterRow[] {
    return this.context.chaptersOf(novelId);
  }

  loadChapters(novelId: number): Promise<ChapterRow[]> {
    return this.context.loadChapters(novelId);
  }

  applyChapterUpdate(row: ChapterRow): void {
    this.context.applyChapterUpdate(row);
  }

  addChapter(novelId: number, title: string, afterSeq: number | null): Promise<ChapterRow> {
    return this.context.addChapter(novelId, title, afterSeq);
  }

  deleteChapter(novelId: number, chapterId: string): Promise<ChapterRow[]> {
    return this.context.deleteChapter(novelId, chapterId);
  }

  moveChapter(novelId: number, chapterId: string, toSeq: number): Promise<ChapterRow[]> {
    return this.context.moveChapter(novelId, chapterId, toSeq);
  }

  paragraphCount(novelId: number, chapterId: string): Promise<number> {
    return this.context.paragraphCount(novelId, chapterId);
  }

  select(id: number | null): void {
    this.context.select(id);
  }

  setView(mode: NovelViewMode): void {
    this.view.set(mode);
    writeStored(VIEW_STORAGE_KEY, mode);
  }

  setQuery(text: string): void {
    this.query.set(text);
  }

  setChapterQuery(text: string): void {
    this.chapterQuery.set(text);
  }

  toggleCollapsed(id: number): void {
    this.collapsedIds.set(toggled(this.collapsedIds(), id));
  }

  toggleTagFilter(tag: string): void {
    this.rawTags.set(toggled(this.filters().tags, tag));
  }

  toggleLangFilter(lang: NovelLang): void {
    this.rawLangs.set(toggled(this.filters().langs, lang));
  }

  clearFilters(): void {
    this.rawTags.set([]);
    this.rawLangs.set([]);
  }

  clearQueryAndFilters(): void {
    this.query.set('');
    this.clearFilters();
  }

  private resetView(): void {
    this.clearFilters();
    this.collapsedIds.set([]);
    this.query.set('');
    this.chapterQuery.set('');
  }

  private buildTagCounts(): TagCount[] {
    return tagCounts(this.novels());
  }

  private buildLangCounts(): LangCount[] {
    return langCounts(this.novels());
  }

  private buildFilters(): NovelFilters {
    const known = new Set<string>();
    for (const entry of this.allTags()) {
      known.add(entry.tag);
    }
    return {
      tags: pruneTags(this.rawTags(), known),
      langs: pruneLangs(this.rawLangs(), this.novels()),
    };
  }

  private buildFilterActive(): boolean {
    const filters = this.filters();
    return filters.tags.length + filters.langs.length > 0;
  }

  private buildVisible(): NovelSummary[] {
    return filterNovels(this.novels(), this.filters(), this.query());
  }

  private buildIsEmpty(): boolean {
    return this.loaded() && this.novels().length === 0;
  }
}
