import { signal } from '@angular/core';

import { defaultKnowledgeLang, EMPTY_KNOWLEDGE, KnowledgeEdit } from '../models/novel.models';
import { KnowledgeEditResult, KnowledgeLang, knowledgeLangsOf } from '../models/novel.models';
import { NovelError, NovelKnowledge, OntologyView, toNovelError } from '../models/novel.models';
import { WireKnowledge } from '../models/novel.models';
import { NovelStoreService } from '../novel-store.service';
import { NovelSource, NovelTranslationCache } from './novel-translation-cache';

function storeKey(novelId: number, lang: KnowledgeLang): string {
  return `${novelId}:${lang}`;
}

export class NovelKnowledgeCache {
  private readonly store = signal<Record<string, NovelKnowledge>>({});
  private readonly ontologySource = signal<OntologyView | null>(null);
  private readonly busy = signal(false);
  private readonly failure = signal<NovelError | null>(null);

  readonly ontologyView = this.ontologySource.asReadonly();
  readonly loading = this.busy.asReadonly();
  readonly error = this.failure.asReadonly();

  constructor(
    private readonly novelStore: NovelStoreService,
    private readonly novels: NovelSource,
    private readonly translation: NovelTranslationCache,
  ) {}

  defaultLangOf(novelId: number): KnowledgeLang {
    return defaultKnowledgeLang(this.novels.novelById(novelId)?.lang);
  }

  langsOf(novelId: number): KnowledgeLang[] {
    return knowledgeLangsOf(this.novels.novelById(novelId)?.lang);
  }

  of(novelId: number, lang: KnowledgeLang): NovelKnowledge {
    return this.store()[storeKey(novelId, lang)] ?? EMPTY_KNOWLEDGE;
  }

  isLoaded(novelId: number, lang: KnowledgeLang): boolean {
    return this.store()[storeKey(novelId, lang)] !== undefined;
  }

  isRunning(novelId: number): boolean {
    return this.translation.isAnalyzing(novelId);
  }

  async ensure(novelId: number, lang: KnowledgeLang): Promise<void> {
    if (!this.isLoaded(novelId, lang)) {
      await this.load(novelId, lang);
    }
  }

  async reload(novelId: number): Promise<void> {
    const loaded: Promise<void>[] = [];
    for (const lang of this.langsOf(novelId)) {
      if (this.isLoaded(novelId, lang)) {
        loaded.push(this.load(novelId, lang));
      }
    }
    await Promise.all(loaded);
  }

  async clear(novelId: number): Promise<void> {
    await this.novelStore.knowledgeClear(novelId);
    await Promise.all([this.reload(novelId), this.novels.load()]);
  }

  async load(novelId: number, lang: KnowledgeLang): Promise<void> {
    this.busy.set(true);
    this.failure.set(null);
    try {
      const wire = await this.novelStore.knowledgeGet(novelId, lang);
      await this.novels.loadChapters(novelId);
      this.storeKnowledge(novelId, lang, wire);
    } catch (cause) {
      this.failure.set(toNovelError(cause));
    } finally {
      this.busy.set(false);
    }
  }

  async apply(
    novelId: number,
    lang: KnowledgeLang,
    edits: KnowledgeEdit[],
  ): Promise<KnowledgeEditResult> {
    const result = await this.novelStore.knowledgeEdit(novelId, lang, edits);
    this.storeKnowledge(novelId, lang, result.knowledge);
    return result;
  }

  async staleAccept(novelId: number, lang: KnowledgeLang, chapters: number[]): Promise<void> {
    const wire = await this.novelStore.knowledgeStaleAccept(novelId, lang, chapters);
    this.storeKnowledge(novelId, lang, wire);
  }

  reset(): void {
    this.store.set({});
    this.ontologySource.set(null);
    this.busy.set(false);
    this.failure.set(null);
  }

  private storeOntology(view: OntologyView): void {
    const current = this.ontologySource();
    if (current?.version !== view.version || current.yaml !== view.yaml) {
      this.ontologySource.set(view);
    }
  }

  private storeKnowledge(novelId: number, lang: KnowledgeLang, wire: WireKnowledge): void {
    this.storeOntology(wire.ontology);
    this.store.set({
      ...this.store(),
      [storeKey(novelId, lang)]: { lang, items: wire.items, analyzed: wire.analyzed },
    });
  }
}
