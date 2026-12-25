import { inject, Injectable, signal } from '@angular/core';
import { DictChange, DictDraft, DictTerm, TargetLang } from '@services/models/novel.models';
import { DictTermPatch, DictTranslationPatch } from '@services/models/novel.models';
import { termDraft, termId, TermPassage, TranslationWarning } from '@services/models/novel.models';
import { NovelContextService } from '@services/novel-context.service';
import { watchWorkspacePath, WorkspaceContextService } from '@services/workspace-context.service';

import { DictionaryView } from './novel.dictionary.models';
import { EMPTY_DICTIONARY_VIEW } from './novel.dictionary.rules';
import { NovelTranslationService } from './novel.translation.service';

@Injectable({ providedIn: 'root' })
export class NovelDictionaryService {
  private readonly context = inject(NovelContextService).dictionary;
  private readonly translation = inject(NovelTranslationService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly views = signal<Record<number, DictionaryView>>({});

  constructor() {
    watchWorkspacePath(this.workspace.current, this.resetViews.bind(this));
  }

  countsOf(novelId: number): Record<string, number> {
    return this.context.countsOf(novelId);
  }

  isLoaded(novelId: number): boolean {
    return this.context.isLoaded(novelId);
  }

  of(novelId: number, excluded = false): DictTerm[] {
    return this.context.of(novelId).filter((term) => term.excluded === excluded);
  }

  selectedOf(novelId: number): DictTerm | null {
    const { selected } = this.viewOf(novelId);
    return this.find(novelId, selected ?? '');
  }

  targetOf(novelId: number): TargetLang {
    return this.viewOf(novelId).target ?? this.translation.targetOf(novelId);
  }

  viewOf(novelId: number): DictionaryView {
    return this.views()[novelId] ?? EMPTY_DICTIONARY_VIEW;
  }

  warningsOf(novelId: number, term: DictTerm): TranslationWarning[] {
    const target = this.targetOf(novelId);
    const id = term.translations[target]?.id;
    const { warnings } = this.translation.of(novelId, target);
    return warnings.filter((warning) => warning.kind === 'dict' && warning.entryId === id);
  }

  add(novelId: number, draft: DictDraft): Promise<DictChange> {
    return this.context.add(novelId, this.targetOf(novelId), draft);
  }

  async clear(novelId: number): Promise<void> {
    await this.context.clear(novelId);
    this.select(novelId, null);
  }

  ensure(novelId: number): Promise<void> {
    return this.context.ensure(novelId);
  }

  exclude(novelId: number, term: DictTerm): Promise<void> {
    const target = this.targetOf(novelId);
    return this.context.exclude(novelId, target, termDraft(term, target));
  }

  find(novelId: number, src: string): DictTerm | null {
    return this.context.of(novelId).find((term) => term.src === src) ?? null;
  }

  loadCounts(novelId: number): Promise<void> {
    return this.context.loadCounts(novelId);
  }

  passages(novelId: number, src: string): Promise<TermPassage[]> {
    return this.context.passages(novelId, this.targetOf(novelId), src);
  }

  recover(novelId: number, term: DictTerm): Promise<void> {
    return this.context.recover(novelId, term);
  }

  remove(novelId: number, term: DictTerm): Promise<void> {
    return this.context.remove(novelId, termId(term));
  }

  restore(novelId: number, src: string): Promise<void> {
    return this.context.restore(novelId, src);
  }

  retranslate(novelId: number, term: DictTerm): Promise<number> {
    const target = this.targetOf(novelId);
    return this.translation.translatePassages(novelId, target, this.warningsOf(novelId, term));
  }

  select(novelId: number, selected: string | null): void {
    this.patchView(novelId, { selected });
  }

  setTarget(novelId: number, target: TargetLang): void {
    this.patchView(novelId, { target });
  }

  show(novelId: number, excluded: boolean, selected: string | null = null): void {
    this.patchView(novelId, { excluded, selected });
  }

  translate(
    novelId: number,
    term: DictTerm,
    target: TargetLang,
    patch: DictTranslationPatch,
  ): Promise<DictChange> {
    const current = term.translations[target];
    return current
      ? this.context.update(novelId, current.id, patch)
      : this.context.add(novelId, target, { ...termDraft(term, target), ...patch });
  }

  update(novelId: number, term: DictTerm, patch: DictTermPatch): Promise<DictChange> {
    return this.context.update(novelId, termId(term), patch);
  }

  private patchView(novelId: number, patch: Partial<DictionaryView>): void {
    this.views.set({ ...this.views(), [novelId]: { ...this.viewOf(novelId), ...patch } });
  }

  private resetViews(): void {
    this.views.set({});
  }
}
