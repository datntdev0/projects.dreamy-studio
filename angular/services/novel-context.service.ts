import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';

import { NovelKnowledgeCache } from './caches/novel-knowledge-cache';
import { ANALYSIS_KIND, NovelTranslationCache } from './caches/novel-translation-cache';
import { ChapterRow, compareNewestFirst, CoverEntry, insertChapter } from './models/novel.models';
import { NovelError, NovelInput, NovelPatch, NovelSummary } from './models/novel.models';
import { NovelTotals, novelTotals, RECENT_LIMIT, recentNovels } from './models/novel.models';
import { KnowledgeLang, toNovelError } from './models/novel.models';
import { PipelineSnapshot } from './models/pipeline.models';
import { NovelStoreService } from './novel-store.service';
import { PipelineStoreService } from './pipeline-store.service';
import { watchWorkspacePath, WorkspaceContextService } from './workspace-context.service';

export interface ChapterChange {
  novelId: number;
  chapterId: string;
}

function coverKey(novel: NovelSummary): string {
  return `${novel.id}:${novel.updatedAt}`;
}

function replaceById(list: NovelSummary[], next: NovelSummary): NovelSummary[] {
  const out: NovelSummary[] = [];
  for (const item of list) {
    out.push(item.id === next.id ? next : item);
  }
  return out;
}

function withoutIds(list: NovelSummary[], ids: Set<number>): NovelSummary[] {
  const out: NovelSummary[] = [];
  for (const item of list) {
    if (!ids.has(item.id)) {
      out.push(item);
    }
  }
  return out;
}

function omitKeys<T>(record: Record<number, T>, ids: Set<number>): Record<number, T> {
  const out: Record<number, T> = {};
  for (const key of Object.keys(record)) {
    const id = Number(key);
    if (!ids.has(id)) {
      out[id] = record[id] as T;
    }
  }
  return out;
}

function sumWords(rows: ChapterRow[]): number {
  let total = 0;
  for (const row of rows) {
    total += row.wordCount;
  }
  return total;
}

function replaceChapter(rows: ChapterRow[], next: ChapterRow): ChapterRow[] {
  const out: ChapterRow[] = [];
  for (const row of rows) {
    out.push(row.id === next.id ? next : row);
  }
  return out;
}

@Injectable({ providedIn: 'root' })
export class NovelContextService {
  private readonly store = inject(NovelStoreService);
  private readonly pipelines = inject(PipelineStoreService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly items = signal<NovelSummary[]>([]);
  private readonly selectedNovelId = signal<number | null>(null);
  private readonly covers = signal<Record<number, CoverEntry>>({});
  private readonly chapterCache = signal<Record<number, ChapterRow[]>>({});
  private readonly lastChapterChange = signal<ChapterChange | null>(null);
  private readonly pendingCovers = new Set<string>();
  private readonly done = signal(false);
  private readonly busy = signal(false);
  private readonly failure = signal<NovelError | null>(null);
  private epoch = 0;

  readonly novels = this.items.asReadonly();
  readonly loaded = this.done.asReadonly();
  readonly loading = this.busy.asReadonly();
  readonly error = this.failure.asReadonly();
  readonly chapterChange = this.lastChapterChange.asReadonly();
  readonly byId = computed(this.buildIndex.bind(this));
  readonly selectedId = computed(this.buildSelectedId.bind(this));
  readonly totals = computed(this.buildTotals.bind(this));
  readonly recent = computed(this.buildRecent.bind(this));
  readonly translation = new NovelTranslationCache(this.store, this.pipelines, this);
  readonly knowledge = new NovelKnowledgeCache(this.store, this, this.translation);

  constructor() {
    watchWorkspacePath(this.workspace.current, this.applyWorkspace.bind(this));
    effect(this.syncFinished.bind(this));
  }

  async load(): Promise<void> {
    const epoch = this.epoch;
    this.busy.set(true);
    this.failure.set(null);
    try {
      const rows = await this.store.novelList();
      if (epoch === this.epoch) {
        this.items.set([...rows].sort(compareNewestFirst));
        this.done.set(true);
      }
    } catch (cause) {
      if (epoch === this.epoch) {
        this.failure.set(toNovelError(cause));
      }
    } finally {
      if (epoch === this.epoch) {
        this.busy.set(false);
      }
    }
  }

  async ensureLoaded(): Promise<void> {
    if (!this.done() && !this.busy()) {
      await this.load();
    }
  }

  novelById(id: number): NovelSummary | undefined {
    return this.byId().get(id);
  }

  select(id: number | null): void {
    this.selectedNovelId.set(id);
  }

  async create(input: NovelInput): Promise<NovelSummary> {
    const created = await this.store.novelCreate(input);
    this.items.set([created, ...this.items()]);
    return created;
  }

  async update(id: number, patch: NovelPatch): Promise<NovelSummary> {
    const before = this.novelById(id);
    const next = await this.store.novelUpdate(id, patch);
    this.items.set(replaceById(this.items(), next));
    if (before) {
      this.carryCover(before, next.updatedAt);
    }
    return next;
  }

  async remove(ids: number[]): Promise<number> {
    const count = await this.store.novelDelete(ids);
    this.dropNovels(ids);
    return count;
  }

  async packageImport(path: string, meta: NovelInput): Promise<NovelSummary> {
    const created = await this.store.packageImport(path, meta);
    this.items.set([created, ...this.items()]);
    return created;
  }

  coverUrl(novel: NovelSummary): string | null {
    const entry = this.covers()[novel.id];
    return entry && entry.updatedAt === novel.updatedAt ? entry.url : null;
  }

  ensureCover(novel: NovelSummary): void {
    const entry = this.covers()[novel.id];
    if (entry && entry.updatedAt === novel.updatedAt) {
      return;
    }
    const key = coverKey(novel);
    if (!this.pendingCovers.has(key)) {
      this.pendingCovers.add(key);
      void this.fetchCover(novel, key);
    }
  }

  async setCover(id: number, dataUrl: string): Promise<NovelSummary> {
    const next = await this.store.novelCoverSet(id, dataUrl);
    this.items.set(replaceById(this.items(), next));
    this.storeCover(next, dataUrl);
    return next;
  }

  async clearCover(id: number): Promise<NovelSummary> {
    const next = await this.store.novelCoverClear(id);
    this.items.set(replaceById(this.items(), next));
    this.storeCover(next, null);
    return next;
  }

  chaptersOf(novelId: number): ChapterRow[] {
    return this.chapterCache()[novelId] ?? [];
  }

  async loadChapters(novelId: number): Promise<ChapterRow[]> {
    const epoch = this.epoch;
    const rows = await this.store.chapterList(novelId);
    if (epoch === this.epoch) {
      this.chapterCache.set({ ...this.chapterCache(), [novelId]: rows });
    }
    return rows;
  }

  notifyChapterChanged(novelId: number, chapterId: string): void {
    this.lastChapterChange.set({ novelId, chapterId });
  }

  applyChapterUpdate(row: ChapterRow): void {
    const rows = this.chaptersOf(row.novelId);
    const next = replaceChapter(rows, row);
    this.chapterCache.set({ ...this.chapterCache(), [row.novelId]: next });
    const novel = this.novelById(row.novelId);
    if (novel) {
      const touched = { ...novel, wordCount: sumWords(next), updatedAt: row.updatedAt };
      this.items.set(replaceById(this.items(), touched));
      this.carryCover(novel, touched.updatedAt);
    }
  }

  async addChapter(novelId: number, title: string, afterSeq: number | null): Promise<ChapterRow> {
    const row = await this.store.chapterAdd(novelId, title, afterSeq);
    this.storeChapters(novelId, insertChapter(this.chaptersOf(novelId), row), row.updatedAt);
    return row;
  }

  async deleteChapter(novelId: number, chapterId: string): Promise<ChapterRow[]> {
    const rows = await this.store.chapterDelete(novelId, chapterId);
    this.storeChapters(novelId, rows, new Date().toISOString());
    return rows;
  }

  async moveChapter(novelId: number, chapterId: string, toSeq: number): Promise<ChapterRow[]> {
    const rows = await this.store.chapterMove(novelId, chapterId, toSeq);
    this.storeChapters(novelId, rows, new Date().toISOString());
    return rows;
  }

  async paragraphCount(novelId: number, chapterId: string): Promise<number> {
    const rows = await this.store.chapterRead(novelId, chapterId);
    return rows.length;
  }

  private applyWorkspace(path: string | null): void {
    this.reset();
    this.translation.reset();
    this.knowledge.reset();
    if (path !== null) {
      void this.load();
    }
  }

  private reset(): void {
    this.epoch += 1;
    this.items.set([]);
    this.selectedNovelId.set(null);
    this.covers.set({});
    this.chapterCache.set({});
    this.lastChapterChange.set(null);
    this.pendingCovers.clear();
    this.done.set(false);
    this.busy.set(false);
    this.failure.set(null);
  }

  private syncFinished(): void {
    const finished = this.translation.finished();
    if (finished) {
      untracked(this.applyFinished.bind(this, finished));
    }
  }

  private applyFinished(pipeline: PipelineSnapshot): void {
    if (pipeline.kind === ANALYSIS_KIND && pipeline.novelId !== null) {
      void this.knowledge.load(pipeline.novelId, pipeline.target as KnowledgeLang);
    }
  }

  private async fetchCover(novel: NovelSummary, key: string): Promise<void> {
    const epoch = this.epoch;
    let url: string | null = null;
    try {
      url = await this.store.novelCoverGet(novel.id);
    } catch {
      url = null;
    }
    this.pendingCovers.delete(key);
    if (epoch === this.epoch) {
      this.storeCover(novel, url);
    }
  }

  private storeCover(novel: NovelSummary, url: string | null): void {
    const entry: CoverEntry = { updatedAt: novel.updatedAt, url };
    this.covers.set({ ...this.covers(), [novel.id]: entry });
  }

  private storeChapters(novelId: number, rows: ChapterRow[], stamp: string): void {
    this.chapterCache.set({ ...this.chapterCache(), [novelId]: rows });
    const novel = this.novelById(novelId);
    if (novel) {
      const touched = {
        ...novel,
        chapterCount: rows.length,
        wordCount: sumWords(rows),
        updatedAt: stamp,
      };
      this.items.set(replaceById(this.items(), touched));
      this.carryCover(novel, stamp);
    }
  }

  private carryCover(before: NovelSummary, updatedAt: string): void {
    const entry = this.covers()[before.id];
    if (entry && entry.updatedAt === before.updatedAt) {
      const carried: CoverEntry = { updatedAt, url: entry.url };
      this.covers.set({ ...this.covers(), [before.id]: carried });
    }
  }

  private dropNovels(ids: number[]): void {
    const gone = new Set(ids);
    this.items.set(withoutIds(this.items(), gone));
    this.covers.set(omitKeys(this.covers(), gone));
    this.chapterCache.set(omitKeys(this.chapterCache(), gone));
    if (!this.byId().has(this.selectedNovelId() ?? -1)) {
      this.selectedNovelId.set(null);
    }
  }

  private buildIndex(): Map<number, NovelSummary> {
    const index = new Map<number, NovelSummary>();
    for (const novel of this.items()) {
      index.set(novel.id, novel);
    }
    return index;
  }

  private buildSelectedId(): number | null {
    const id = this.selectedNovelId();
    return id !== null && this.byId().has(id) ? id : null;
  }

  private buildTotals(): NovelTotals {
    return novelTotals(this.items());
  }

  private buildRecent(): NovelSummary[] {
    return recentNovels(this.items(), RECENT_LIMIT);
  }
}
