import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import { WorkspaceContextService } from '@services/workspace-context.service';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';
import { DialogService } from '@shared/dialogs/dialog.service';
import { LanguageKey, LanguageParams } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';

// prettier-ignore
import { KnowledgeEdit, KnowledgeEditResult, KnowledgeIssue, KnowledgeLang, KnowledgeTab, KnowledgeView, KnowledgeVisibility, NovelKnowledge, OntologyView, WireKnowledge } from './novel.knowledge.models';
import { buildOntology, EMPTY_ONTOLOGY, Ontology } from './novel.knowledge.ontology';
import { checkKnowledge, EMPTY_KNOWLEDGE, emptyView, visibilityOf } from './novel.knowledge.rules';
import { AnalysisStatus, NovelError } from './novel.models';
import { toNovelError } from './novel.rules';
import { NovelService } from './novel.service';
import { targetsOf } from './novel.translation.rules';
import { ANALYSIS_KIND, NovelTranslationService } from './novel.translation.service';

function storeKey(novelId: number, lang: KnowledgeLang): string {
  return `${novelId}:${lang}`;
}

@Injectable({ providedIn: 'root' })
export class NovelKnowledgeService {
  private readonly ipc = inject(DesktopIpcService);
  private readonly novels = inject(NovelService);
  private readonly translation = inject(NovelTranslationService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly languageService = inject(LanguageService);
  private readonly dialogs = inject(DialogService);
  private readonly store = signal<Record<string, NovelKnowledge>>({});
  private readonly views = signal<Record<number, KnowledgeView>>({});
  private workspacePath: string | null | undefined = undefined;

  readonly ontology = signal<Ontology>(EMPTY_ONTOLOGY);
  readonly loading = signal(false);
  readonly error = signal<NovelError | null>(null);

  constructor() {
    effect(this.syncWorkspace.bind(this));
    effect(this.syncFinished.bind(this));
  }

  defaultLangOf(novelId: number): KnowledgeLang {
    const lang = this.novels.novelById(novelId)?.lang;
    const targets = targetsOf(lang);
    if (lang === 'VI') {
      return 'src';
    }
    return targets.includes('VI') ? 'VI' : (targets[0] ?? 'src');
  }

  of(novelId: number, lang: KnowledgeLang = this.viewOf(novelId).lang): NovelKnowledge {
    return this.store()[storeKey(novelId, lang)] ?? EMPTY_KNOWLEDGE;
  }

  isLoaded(novelId: number, lang: KnowledgeLang = this.viewOf(novelId).lang): boolean {
    return this.store()[storeKey(novelId, lang)] !== undefined;
  }

  viewOf(novelId: number): KnowledgeView {
    return this.views()[novelId] ?? emptyView(this.defaultLangOf(novelId));
  }

  isRunning(novelId: number): boolean {
    return this.translation.isAnalyzing(novelId);
  }

  analyzedCountOf(novelId: number): number {
    return Object.keys(this.of(novelId).analyzed).length;
  }

  analysisOf(novelId: number, seq: number): AnalysisStatus {
    const found = this.langsOf(novelId)
      .map((lang) => this.of(novelId, lang).analyzed[seq])
      .filter((chapter) => chapter !== undefined);
    if (found.length === 0) {
      return 'none';
    }
    return found.some((chapter) => !chapter.stale) ? 'done' : 'stale';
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

  async ensure(novelId: number, lang: KnowledgeLang = this.viewOf(novelId).lang): Promise<void> {
    if (!this.isLoaded(novelId, lang)) {
      await this.load(novelId, lang);
    }
  }

  async ensureAll(novelId: number): Promise<void> {
    await Promise.all(this.langsOf(novelId).map((lang) => this.ensure(novelId, lang)));
  }

  async reload(novelId: number): Promise<void> {
    const langs = this.langsOf(novelId).filter((lang) => this.isLoaded(novelId, lang));
    await Promise.all(langs.map((lang) => this.load(novelId, lang)));
  }

  async load(novelId: number, lang: KnowledgeLang = this.viewOf(novelId).lang): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const wire = await this.ipc.invoke<WireKnowledge>('knowledge_get', { novelId, lang });
      await this.novels.loadChapters(novelId);
      this.storeKnowledge(novelId, lang, wire);
    } catch (cause) {
      this.error.set(toNovelError(cause));
    } finally {
      this.loading.set(false);
    }
  }

  async apply(novelId: number, edits: KnowledgeEdit[]): Promise<KnowledgeEditResult> {
    const lang = this.viewOf(novelId).lang;
    const result = await this.ipc.invoke<KnowledgeEditResult>('knowledge_edit', {
      novelId,
      lang,
      edits,
    });
    this.storeKnowledge(novelId, lang, result.knowledge);
    this.followRemap(novelId, lang, result);
    return result;
  }

  async remove(novelId: number, ids: string[]): Promise<void> {
    await this.apply(
      novelId,
      ids.map((id) => ({ k: 'del', id })),
    );
  }

  async confirmRemove(novelId: number, ids: string[], name: string): Promise<void> {
    await this.dialogs.ask({
      title: this.translate('novel.knowledge.remove.title'),
      eyebrow: this.translate('novel.knowledge.edit.eyebrow'),
      message: this.translate('novel.knowledge.remove.message', { name }),
      warning: this.translate('novel.knowledge.remove.warning'),
      confirmLabel: this.translate('novel.knowledge.remove.confirm'),
      confirmIcon: 'trash',
      cancelLabel: this.translate('common.cancel'),
      closeLabel: this.translate('novel.dialog.close'),
      tone: 'danger',
      onConfirm: this.remove.bind(this, novelId, ids),
    });
  }

  async staleAccept(novelId: number, chapters: number[]): Promise<void> {
    const lang = this.viewOf(novelId).lang;
    const wire = await this.ipc.invoke<WireKnowledge>('knowledge_stale_accept', {
      novelId,
      lang,
      chapters,
    });
    this.storeKnowledge(novelId, lang, wire);
  }

  async analyze(
    novelId: number,
    seqs: number[],
    lang: KnowledgeLang,
    _overwrite: boolean,
  ): Promise<void> {
    const chapterIds = this.novels
      .chaptersOf(novelId)
      .filter((row) => seqs.includes(row.seq))
      .map((row) => row.id);
    await this.translation.startAnalysis(novelId, lang, chapterIds);
  }

  reset(): void {
    this.store.set({});
    this.views.set({});
    this.ontology.set(EMPTY_ONTOLOGY);
    this.loading.set(false);
    this.error.set(null);
  }

  private langsOf(novelId: number): KnowledgeLang[] {
    return ['src', ...targetsOf(this.novels.novelById(novelId)?.lang)];
  }

  private translate(key: LanguageKey, params?: LanguageParams): string {
    return this.languageService.translate(key, params);
  }

  private storeOntology(view: OntologyView): void {
    const current = this.ontology();
    if (current.version !== view.version || current.yaml !== view.yaml) {
      this.ontology.set(buildOntology(view));
    }
  }

  private storeKnowledge(novelId: number, lang: KnowledgeLang, wire: WireKnowledge): void {
    this.storeOntology(wire.ontology);
    this.store.set({
      ...this.store(),
      [storeKey(novelId, lang)]: { lang, items: wire.items, analyzed: wire.analyzed },
    });
  }

  private followRemap(novelId: number, lang: KnowledgeLang, result: KnowledgeEditResult): void {
    const view = this.viewOf(novelId);
    if (view.lang !== lang || view.sel === null) {
      return;
    }
    const next = result.remap[view.sel] ?? view.sel;
    this.select(novelId, result.knowledge.items.some((item) => item.id === next) ? next : null);
  }

  private syncFinished(): void {
    const finished = this.translation.finished();
    if (finished && finished.kind === ANALYSIS_KIND && finished.novelId !== null) {
      untracked(this.load.bind(this, finished.novelId, finished.target as KnowledgeLang));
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
}
