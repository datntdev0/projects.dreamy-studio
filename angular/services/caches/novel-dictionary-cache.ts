import { signal } from '@angular/core';

import { DictChange, DictDraft, DictTerm, TARGET_LANGS, TargetLang } from '../models/novel.models';
import { termDraft, TermPassage } from '../models/novel.models';
import { NovelStoreService } from '../novel-store.service';
import { NovelTranslationCache } from './novel-translation-cache';

const NO_COUNTS: Record<string, number> = {};
const NO_TERMS: DictTerm[] = [];

export class NovelDictionaryCache {
  private readonly counts = signal<Record<number, Record<string, number>>>({});
  private readonly terms = signal<Record<number, DictTerm[]>>({});
  private latest: Record<number, number> = {};
  private pending: Record<number, Promise<void>> = {};
  private ticket = 0;

  constructor(
    private readonly novelStore: NovelStoreService,
    private readonly translation: NovelTranslationCache,
  ) {}

  countsOf(novelId: number): Record<string, number> {
    return this.counts()[novelId] ?? NO_COUNTS;
  }

  of(novelId: number): DictTerm[] {
    return this.terms()[novelId] ?? NO_TERMS;
  }

  isLoaded(novelId: number): boolean {
    return this.terms()[novelId] !== undefined;
  }

  async add(novelId: number, target: TargetLang, draft: DictDraft): Promise<DictChange> {
    const change = await this.novelStore.translationDictAdd(novelId, target, draft);
    await this.sync(novelId);
    return change;
  }

  async clear(novelId: number): Promise<void> {
    await this.novelStore.translationDictClear(novelId);
    await this.sync(novelId);
  }

  async ensure(novelId: number): Promise<void> {
    if (!this.isLoaded(novelId)) {
      this.pending[novelId] ??= this.load(novelId);
      await this.pending[novelId];
    }
  }

  async exclude(novelId: number, target: TargetLang, draft: DictDraft): Promise<void> {
    await this.novelStore.translationDictExclude(novelId, target, draft);
    await this.sync(novelId);
  }

  async load(novelId: number): Promise<void> {
    this.ticket += 1;
    const ticket = this.ticket;
    this.latest[novelId] = ticket;
    try {
      const terms = (await this.novelStore.translationDictTerms(novelId)) ?? NO_TERMS;
      if (this.latest[novelId] === ticket) {
        this.terms.set({ ...this.terms(), [novelId]: terms });
      }
    } catch {
      delete this.pending[novelId];
    }
  }

  async loadCounts(novelId: number): Promise<void> {
    try {
      const counts = (await this.novelStore.translationDictCounts(novelId)) ?? NO_COUNTS;
      this.counts.set({ ...this.counts(), [novelId]: counts });
    } catch {
      this.counts.set({ ...this.counts(), [novelId]: NO_COUNTS });
    }
  }

  passages(novelId: number, target: TargetLang, src: string): Promise<TermPassage[]> {
    return this.novelStore.translationDictPassages(novelId, target, src);
  }

  async recover(novelId: number, term: DictTerm): Promise<void> {
    for (const target of TARGET_LANGS) {
      if (term.translations[target]) {
        const draft = termDraft(term, target);
        await this.novelStore.translationDictAdd(novelId, target, draft);
        if (term.excluded) {
          await this.novelStore.translationDictExclude(novelId, target, draft);
        }
      }
    }
    await this.sync(novelId);
  }

  async remove(novelId: number, id: number): Promise<void> {
    await this.novelStore.translationDictDelete(novelId, id);
    await this.sync(novelId);
  }

  reset(): void {
    this.counts.set({});
    this.terms.set({});
    this.latest = {};
    this.pending = {};
  }

  async restore(novelId: number, src: string): Promise<void> {
    await this.novelStore.translationDictRestore(novelId, src);
    await this.sync(novelId);
  }

  async sync(novelId: number): Promise<void> {
    await Promise.all([this.load(novelId), this.translation.refreshLoaded(novelId)]);
  }

  async update(novelId: number, id: number, patch: Partial<DictDraft>): Promise<DictChange> {
    const change = await this.novelStore.translationDictUpdate(novelId, id, patch);
    await this.sync(novelId);
    return change;
  }
}
