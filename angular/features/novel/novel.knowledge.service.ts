import { computed, inject, Injectable, signal } from '@angular/core';
import { ChapterRow, KnowledgeEdit, KnowledgeEditResult } from '@services/models/novel.models';
import { KnowledgeLang } from '@services/models/novel.models';
import { NovelKnowledge } from '@services/models/novel.models';
import { NovelContextService } from '@services/novel-context.service';
import { watchWorkspacePath, WorkspaceContextService } from '@services/workspace-context.service';
import { LanguageKey, LanguageParams } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';

import { KnowledgeIssue, KnowledgeTab, KnowledgeView } from './novel.knowledge.models';
import { KnowledgeVisibility } from './novel.knowledge.models';
import { buildOntology, EMPTY_ONTOLOGY, Ontology } from './novel.knowledge.ontology';
import { batchesOf, checkKnowledge, emptyView, visibilityOf } from './novel.knowledge.rules';
import { AnalysisStatus } from './novel.models';
import { NovelService } from './novel.service';
import { NovelTranslationService } from './novel.translation.service';

function isDefined<T>(value: T | undefined): value is T {
  return value !== undefined;
}

function isFresh(chapter: { stale: boolean }): boolean {
  return !chapter.stale;
}

function rowsOfSeqs(rows: ChapterRow[], seqs: number[]): ChapterRow[] {
  return rows.filter((row) => seqs.includes(row.seq));
}

function hasItemId(id: string, item: { id: string }): boolean {
  return item.id === id;
}

@Injectable({ providedIn: 'root' })
export class NovelKnowledgeService {
  private readonly context = inject(NovelContextService).knowledge;
  private readonly novels = inject(NovelService);
  private readonly translation = inject(NovelTranslationService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly languageService = inject(LanguageService);
  private readonly views = signal<Record<number, KnowledgeView>>({});

  readonly ontology = computed(this.buildOntology.bind(this));
  readonly loading = this.context.loading;
  readonly error = this.context.error;

  constructor() {
    watchWorkspacePath(this.workspace.current, this.resetViews.bind(this));
  }

  defaultLangOf(novelId: number): KnowledgeLang {
    return this.context.defaultLangOf(novelId);
  }

  of(novelId: number, lang: KnowledgeLang = this.viewOf(novelId).lang): NovelKnowledge {
    return this.context.of(novelId, lang);
  }

  isLoaded(novelId: number, lang: KnowledgeLang = this.viewOf(novelId).lang): boolean {
    return this.context.isLoaded(novelId, lang);
  }

  viewOf(novelId: number): KnowledgeView {
    return this.views()[novelId] ?? emptyView(this.defaultLangOf(novelId));
  }

  isRunning(novelId: number): boolean {
    return this.context.isRunning(novelId);
  }

  analyzedCountOf(novelId: number): number {
    return Object.keys(this.of(novelId).analyzed).length;
  }

  analysisOf(novelId: number, seq: number): AnalysisStatus {
    const found = this.context
      .langsOf(novelId)
      .map(this.analyzedChapter.bind(this, novelId, seq))
      .filter(isDefined);
    if (found.length === 0) {
      return 'none';
    }
    return found.some(isFresh) ? 'done' : 'stale';
  }

  analyzedSeqCountOf(novelId: number, seqs: number[]): number {
    return seqs.filter((seq) => this.analysisOf(novelId, seq) !== 'none').length;
  }

  issuesOf(novelId: number): KnowledgeIssue[] {
    return checkKnowledge(this.ontology(), this.of(novelId).items, this.translate.bind(this));
  }

  visibleOf(novelId: number): KnowledgeVisibility {
    const view = this.viewOf(novelId);
    return visibilityOf(this.of(novelId).items, view.spoiler ? view.upTo : null);
  }

  patchView(novelId: number, patch: Partial<KnowledgeView>): void {
    this.views.set({ ...this.views(), [novelId]: { ...this.viewOf(novelId), ...patch } });
  }

  setTab(novelId: number, tab: KnowledgeTab): void {
    this.patchView(novelId, { tab });
  }

  setLang(novelId: number, lang: KnowledgeLang): void {
    this.patchView(novelId, { lang, sel: null });
    void this.ensure(novelId, lang);
  }

  select(novelId: number, id: string | null): void {
    this.patchView(novelId, { sel: id });
  }

  clearFilters(novelId: number): void {
    this.patchView(novelId, { q: '', type: 'all', chapter: 0, onlyIssues: false });
  }

  ensure(novelId: number, lang: KnowledgeLang = this.viewOf(novelId).lang): Promise<void> {
    return this.context.ensure(novelId, lang);
  }

  async ensureAll(novelId: number): Promise<void> {
    await Promise.all(
      this.context.langsOf(novelId).map(this.context.ensure.bind(this.context, novelId)),
    );
  }

  reload(novelId: number): Promise<void> {
    return this.context.reload(novelId);
  }

  async clear(novelId: number): Promise<void> {
    this.select(novelId, null);
    await this.context.clear(novelId);
  }

  load(novelId: number, lang: KnowledgeLang = this.viewOf(novelId).lang): Promise<void> {
    return this.context.load(novelId, lang);
  }

  async apply(novelId: number, edits: KnowledgeEdit[]): Promise<KnowledgeEditResult> {
    const lang = this.viewOf(novelId).lang;
    const result = await this.context.apply(novelId, lang, edits);
    this.followRemap(novelId, lang, result);
    return result;
  }

  async remove(novelId: number, ids: string[]): Promise<void> {
    await this.apply(
      novelId,
      ids.map((id) => ({ k: 'del', id })),
    );
  }

  staleAccept(novelId: number, chapters: number[]): Promise<void> {
    return this.context.staleAccept(novelId, this.viewOf(novelId).lang, chapters);
  }

  async analyze(
    novelId: number,
    seqs: number[],
    lang: KnowledgeLang,
    _overwrite: boolean,
  ): Promise<void> {
    const rows = this.novels.chaptersOf(novelId);
    const batches = batchesOf(seqs)
      .map(rowsOfSeqs.bind(null, rows))
      .filter((batch) => batch.length > 0);
    await this.translation.startAnalysis(novelId, lang, batches);
  }

  private analyzedChapter(
    novelId: number,
    seq: number,
    lang: KnowledgeLang,
  ): { stale: boolean } | undefined {
    return this.of(novelId, lang).analyzed[seq];
  }

  private translate(key: LanguageKey, params?: LanguageParams): string {
    return this.languageService.translate(key, params);
  }

  private buildOntology(): Ontology {
    const view = this.context.ontologyView();
    return view ? buildOntology(view) : EMPTY_ONTOLOGY;
  }

  private followRemap(novelId: number, lang: KnowledgeLang, result: KnowledgeEditResult): void {
    const view = this.viewOf(novelId);
    if (view.lang !== lang || view.sel === null) {
      return;
    }
    const next = result.remap[view.sel] ?? view.sel;
    this.select(novelId, result.knowledge.items.some(hasItemId.bind(null, next)) ? next : null);
  }

  private resetViews(): void {
    this.views.set({});
  }
}
