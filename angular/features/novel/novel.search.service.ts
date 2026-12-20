import { inject, Injectable, signal } from '@angular/core';
import { ChapterMatch, toNovelError } from '@services/models/novel.models';
import { targetsOf } from '@services/models/novel.models';
import { NovelStoreService } from '@services/novel-store.service';
import { watchWorkspacePath, WorkspaceContextService } from '@services/workspace-context.service';

import { NovelChaptersService } from './novel.chapters.service';
import { ReaderLang, ReplaceOutcome, ReplacePlan, ReplaceSpec } from './novel.models';
import { SearchFilter, SearchState, VersionMatch } from './novel.models';
import { paragraphTexts } from './novel.rules';
import { addOutcome, EMPTY_SEARCH, matchTranslation, NO_REPLACEMENT } from './novel.search.rules';
import { planReplacement, versionMatch, withPassages } from './novel.search.rules';
import { NovelService } from './novel.service';
import { passageTexts } from './novel.translation.rules';
import { NovelTranslationService } from './novel.translation.service';

@Injectable({ providedIn: 'root' })
export class NovelSearchService {
  private readonly store = inject(NovelStoreService);
  private readonly novels = inject(NovelService);
  private readonly reader = inject(NovelChaptersService);
  private readonly translation = inject(NovelTranslationService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly states = signal<Record<number, SearchState>>({});
  private tickets: Record<number, number> = {};

  constructor() {
    watchWorkspacePath(this.workspace.current, this.applyWorkspace.bind(this));
  }

  stateOf(novelId: number): SearchState {
    return this.states()[novelId] ?? EMPTY_SEARCH;
  }

  setFilter(novelId: number, filter: SearchFilter): void {
    this.patch(novelId, { filter });
  }

  setReplacement(novelId: number, replacement: string): void {
    this.patch(novelId, { replacement });
  }

  clear(novelId: number): void {
    this.tickets[novelId] = (this.tickets[novelId] ?? 0) + 1;
    this.patch(novelId, { query: '', loading: false, error: null, results: [] });
  }

  async search(novelId: number, query: string): Promise<void> {
    const needle = query.trim();
    if (!needle) {
      this.clear(novelId);
      return;
    }
    const ticket = (this.tickets[novelId] ?? 0) + 1;
    this.tickets[novelId] = ticket;
    this.patch(novelId, { query: needle, loading: true, error: null });
    try {
      const results = await this.collect(novelId, needle);
      if (this.tickets[novelId] === ticket) {
        this.patch(novelId, { results });
      }
    } catch (cause) {
      if (this.tickets[novelId] === ticket) {
        this.patch(novelId, { results: [], error: toNovelError(cause) });
      }
    } finally {
      if (this.tickets[novelId] === ticket) {
        this.patch(novelId, { loading: false });
      }
    }
  }

  async open(novelId: number, version: ReaderLang, seq: number, n: number | null): Promise<void> {
    this.alignView(novelId, version);
    if (this.reader.mode() === 'write') {
      this.reader.setMode('read');
    }
    await this.reader.openReader(novelId, seq, n ?? undefined);
  }

  async replace(novelId: number, matches: VersionMatch[]): Promise<ReplaceOutcome> {
    const { query, replacement } = this.stateOf(novelId);
    let outcome = NO_REPLACEMENT;
    this.patch(novelId, { replacing: true });
    try {
      for (const match of matches) {
        const done = await this.replaceVersion(novelId, match, { query, replacement });
        outcome = addOutcome(outcome, done);
      }
    } finally {
      await this.finishReplace(novelId);
    }
    return outcome;
  }

  private async replaceVersion(
    novelId: number,
    match: VersionMatch,
    spec: ReplaceSpec,
  ): Promise<ReplaceOutcome> {
    let outcome = NO_REPLACEMENT;
    try {
      for (const chapter of match.chapters) {
        if (!(await this.canReplace(novelId))) {
          break;
        }
        const done = await this.replaceChapter(novelId, match.version, chapter, spec);
        outcome = addOutcome(outcome, done);
      }
    } finally {
      if (match.version !== 'src' && outcome.replaced > 0) {
        await this.translation.refreshWarnings(novelId, match.version);
      }
    }
    return outcome;
  }

  private async replaceChapter(
    novelId: number,
    version: ReaderLang,
    match: ChapterMatch,
    spec: ReplaceSpec,
  ): Promise<ReplaceOutcome> {
    const texts = await this.readTexts(novelId, version, match.chapterId);
    const title = this.ownTitle(novelId, version, match.chapterId);
    const plan = planReplacement(match, title, texts, spec);
    if (version === 'src') {
      await this.writeSource(novelId, match.chapterId, texts, plan);
    } else if (plan.outcome.replaced > 0) {
      await this.translation.patchChapter(novelId, version, match.chapterId, {
        title: plan.title ?? undefined,
        passages: plan.passages,
      });
    }
    return plan.outcome;
  }

  private async writeSource(
    novelId: number,
    chapterId: string,
    texts: string[],
    plan: ReplacePlan,
  ): Promise<void> {
    if (plan.passages.length > 0) {
      await this.reader.saveChapter(novelId, chapterId, withPassages(texts, plan.passages));
    }
    if (plan.title !== null) {
      await this.reader.saveTitle(novelId, chapterId, plan.title);
    }
  }

  private async readTexts(
    novelId: number,
    version: ReaderLang,
    chapterId: string,
  ): Promise<string[]> {
    if (version === 'src') {
      return paragraphTexts(await this.store.chapterRead(novelId, chapterId));
    }
    return passageTexts(this.translation.of(novelId, version).chapters[chapterId] ?? null);
  }

  private ownTitle(novelId: number, version: ReaderLang, chapterId: string): string | null {
    if (version === 'src') {
      const row = this.novels.chaptersOf(novelId).find((entry) => entry.id === chapterId);
      return row?.title ?? null;
    }
    return this.translation.titleOf(novelId, chapterId, version);
  }

  private async canReplace(novelId: number): Promise<boolean> {
    return (await this.reader.flushWriting()) && this.stateOf(novelId).replacing;
  }

  private async finishReplace(novelId: number): Promise<void> {
    if (this.stateOf(novelId).replacing) {
      this.patch(novelId, { replacing: false });
      await this.search(novelId, this.stateOf(novelId).query);
    }
  }

  private async collect(novelId: number, needle: string): Promise<VersionMatch[]> {
    const [source, translated] = await Promise.all([
      this.store.novelSearch(novelId, needle),
      this.searchTranslations(novelId, needle),
    ]);
    return [versionMatch('src', source), ...translated];
  }

  private async searchTranslations(novelId: number, needle: string): Promise<VersionMatch[]> {
    const targets = targetsOf(this.novels.novelById(novelId)?.lang);
    await Promise.all(targets.map((target) => this.translation.ensure(novelId, target)));
    const rows = this.novels.chaptersOf(novelId);
    return targets.map((target) =>
      versionMatch(target, matchTranslation(rows, this.translation.of(novelId, target), needle)),
    );
  }

  private alignView(novelId: number, version: ReaderLang): void {
    const view = this.reader.viewOf(novelId);
    if (view.lang === version || (version === 'src' && view.layout === 'parallel')) {
      return;
    }
    this.reader.setLang(novelId, version);
  }

  private patch(novelId: number, patch: Partial<SearchState>): void {
    this.states.set({ ...this.states(), [novelId]: { ...this.stateOf(novelId), ...patch } });
  }

  private applyWorkspace(): void {
    this.states.set({});
    this.tickets = {};
  }
}
