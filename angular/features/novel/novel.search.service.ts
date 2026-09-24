import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import { WorkspaceContextService } from '@services/workspace-context.service';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { NovelChaptersService } from './novel.chapters.service';
import { ChapterMatch, ReaderLang, SearchFilter, SearchState, VersionMatch } from './novel.models';
import { toNovelError } from './novel.rules';
import { EMPTY_SEARCH, matchTranslation, versionMatch } from './novel.search.rules';
import { NovelService } from './novel.service';
import { targetsOf } from './novel.translation.rules';
import { NovelTranslationService } from './novel.translation.service';

@Injectable({ providedIn: 'root' })
export class NovelSearchService {
  private readonly ipc = inject(DesktopIpcService);
  private readonly novels = inject(NovelService);
  private readonly reader = inject(NovelChaptersService);
  private readonly translation = inject(NovelTranslationService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly states = signal<Record<number, SearchState>>({});
  private tickets: Record<number, number> = {};
  private workspacePath: string | null | undefined = undefined;

  constructor() {
    effect(this.syncWorkspace.bind(this));
  }

  stateOf(novelId: number): SearchState {
    return this.states()[novelId] ?? EMPTY_SEARCH;
  }

  setFilter(novelId: number, filter: SearchFilter): void {
    this.patch(novelId, { filter });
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

  private async collect(novelId: number, needle: string): Promise<VersionMatch[]> {
    const [source, translated] = await Promise.all([
      this.ipc.invoke<ChapterMatch[]>('novel_search', { novelId, query: needle }),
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

  private syncWorkspace(): void {
    const path = this.workspace.current()?.path ?? null;
    untracked(this.applyWorkspace.bind(this, path));
  }

  private applyWorkspace(path: string | null): void {
    if (path !== this.workspacePath) {
      this.workspacePath = path;
      this.states.set({});
      this.tickets = {};
    }
  }
}
