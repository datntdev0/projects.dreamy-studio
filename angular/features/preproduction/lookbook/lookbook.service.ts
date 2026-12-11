import { inject, Injectable, signal } from '@angular/core';
import { LookbookContextService } from '@services/lookbook-context.service';
import { NovelKnowledge } from '@services/models/novel.models';
import { toProjectError } from '@services/models/project.models';
import { NovelContextService } from '@services/novel-context.service';
import { ProjectContextService } from '@services/project-context.service';
import { PromptContextService } from '@services/prompt-context.service';
import { watchWorkspacePath, WorkspaceContextService } from '@services/workspace-context.service';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { knowledgeSubjects, lookText } from './lookbook.knowledge';
import { KbSubject, LookbookBook, LookbookContext, LookbookEngineId } from './lookbook.models';
import { LookbookEntry, LookbookImage, LookbookKind, LookbookVariant } from './lookbook.models';
import { LookbookView } from './lookbook.models';
import { blankVariant, buildContext, DEFAULT_VIEW, emptyBook } from './lookbook.rules';
import { entryFromSubject, findTarget, kindDef, mapEntry, mapVariant } from './lookbook.rules';
import { nextSeq, promptKindOf, promptValuesOf, withActive, withVersion } from './lookbook.rules';
import { withoutVersion } from './lookbook.rules';
import { LookbookStoreService } from './lookbook.store.service';

const EMPTY_BOOK = emptyBook();
const LOOKBOOK_CHANGED_EVENT = 'lookbook-changed';
const MAX_RELOAD_ATTEMPTS = 3;

interface LookbookChangedPayload {
  projectId: number;
}

@Injectable({ providedIn: 'root' })
export class LookbookService {
  private readonly ipc = inject(DesktopIpcService);
  private readonly novels = inject(NovelContextService);
  private readonly knowledge = this.novels.knowledge;
  private readonly projects = inject(ProjectContextService);
  private readonly language = inject(LanguageService);
  private readonly prompts = inject(PromptContextService);
  private readonly store = inject(LookbookStoreService);
  private readonly context = inject(LookbookContextService);
  private readonly toasts = inject(ToastService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly books = signal<Record<number, LookbookBook>>({});
  private readonly views = signal<Record<number, LookbookView>>({});
  private readonly projections = new WeakMap<NovelKnowledge, KbSubject[]>();
  private readonly loads = new Map<number, Promise<void>>();
  private readonly saves = new Map<number, Promise<void>>();
  private readonly edits = new Map<number, number>();

  constructor() {
    watchWorkspacePath(this.workspace.current, this.reset.bind(this));
    void this.ipc.onEvent<LookbookChangedPayload>(
      LOOKBOOK_CHANGED_EVENT,
      this.onLookbookChanged.bind(this),
    );
  }

  async ensureLoaded(projectId: number): Promise<void> {
    await Promise.all([
      this.projects.ensureLoaded(),
      this.novels.ensureLoaded(),
      this.prompts.ensureLoaded(),
      this.loadBook(projectId),
    ]);
    const novelId = this.novelOf(projectId);
    if (novelId !== null) {
      await this.knowledge.ensure(novelId, this.knowledge.defaultLangOf(novelId));
    }
  }

  async reload(projectId: number): Promise<void> {
    for (let attempt = 0; this.isLoaded(projectId) && attempt < MAX_RELOAD_ATTEMPTS; attempt++) {
      await this.saves.get(projectId);
      const stamp = this.editsOf(projectId);
      const book = await this.fetchFresh(projectId);
      if (book && stamp === this.editsOf(projectId) && !this.saves.has(projectId)) {
        this.books.update((books) => ({ ...books, [projectId]: book }));
        this.context.markSaved(projectId);
        return;
      }
    }
  }

  isLoaded(projectId: number): boolean {
    return this.books()[projectId] !== undefined;
  }

  viewOf(projectId: number): LookbookView {
    return this.views()[projectId] ?? DEFAULT_VIEW;
  }

  bookOf(projectId: number): LookbookBook {
    return this.books()[projectId] ?? EMPTY_BOOK;
  }

  subjectsOf(projectId: number): KbSubject[] {
    const knowledge = this.knowledgeOf(projectId);
    if (!knowledge) {
      return [];
    }
    const cached = this.projections.get(knowledge);
    if (cached) {
      return cached;
    }
    const subjects = knowledgeSubjects(knowledge);
    this.projections.set(knowledge, subjects);
    return subjects;
  }

  contextOf(projectId: number): LookbookContext {
    return buildContext(
      projectId,
      this.bookOf(projectId),
      this.subjectsOf(projectId),
      this.viewOf(projectId),
    );
  }

  selectKind(projectId: number, kind: LookbookKind): void {
    this.patchView(projectId, { kind, entryId: null, variantId: null });
  }

  selectEntry(projectId: number, entryId: string): void {
    const entry = this.bookOf(projectId).entries.find((item) => item.id === entryId);
    if (entry) {
      this.patchView(projectId, { kind: entry.kind, entryId, variantId: null });
    }
  }

  selectVariant(projectId: number, variantId: string): void {
    this.patchView(projectId, { variantId });
  }

  pickVersion(projectId: number, entryId: string, variantId: string, no: number): void {
    this.changeVariant(projectId, entryId, variantId, (variant) => withActive(variant, no));
  }

  deleteVersion(projectId: number, entryId: string, variantId: string, no: number): void {
    this.changeVariant(projectId, entryId, variantId, (variant) => withoutVersion(variant, no));
  }

  addVersion(projectId: number, entryId: string, variantId: string, image: LookbookImage): void {
    this.changeVariant(projectId, entryId, variantId, (variant) => withVersion(variant, image));
  }

  async clear(projectId: number): Promise<void> {
    await this.loadBook(projectId);
    await this.saves.get(projectId);
    const book: LookbookBook = { ...this.bookOf(projectId), groups: [], entries: [] };
    await this.store.save(projectId, book);
    this.books.update((books) => ({ ...books, [projectId]: book }));
    this.context.markSaved(projectId);
    this.views.update((views) => ({ ...views, [projectId]: DEFAULT_VIEW }));
  }

  fail(key: LanguageKey, cause: unknown): void {
    const detail = toProjectError(cause).detail;
    this.toasts.show(`${this.language.translate(key)} ${detail}`.trim(), 'danger');
  }

  setEngine(projectId: number, engine: LookbookEngineId): void {
    this.updateBook(projectId, (book) => ({ ...book, engine }));
  }

  addGroup(projectId: number, kind: LookbookKind, name?: string): string | null {
    const clean = (name ?? this.language.translate('lookbook.new.group')).trim();
    if (!clean) {
      return null;
    }
    const book = nextSeq(this.bookOf(projectId));
    const id = `g-${book.seq}`;
    this.setBook(projectId, { ...book, groups: [...book.groups, { id, kind, name: clean }] });
    return id;
  }

  renameGroup(projectId: number, groupId: string, name: string): void {
    const clean = name.trim();
    if (clean) {
      this.updateBook(projectId, (book) => ({
        ...book,
        groups: book.groups.map((group) =>
          group.id === groupId ? { ...group, name: clean } : group,
        ),
      }));
    }
  }

  removeGroup(projectId: number, groupId: string): void {
    this.updateBook(projectId, (book) => ({
      ...book,
      groups: book.groups.filter((group) => group.id !== groupId),
      entries: book.entries.map((entry) =>
        entry.groupId === groupId ? { ...entry, groupId: null } : entry,
      ),
    }));
  }

  setEntryGroup(projectId: number, entryId: string, groupId: string | null): void {
    this.changeEntry(projectId, entryId, (entry) => ({ ...entry, groupId }));
  }

  addEntry(projectId: number, kind: LookbookKind): void {
    const book = nextSeq(this.bookOf(projectId));
    const id = `e-${book.seq}`;
    const entry: LookbookEntry = {
      id,
      kind,
      kbId: null,
      name: this.language.translate(kindDef(kind).newNameKey),
      groupId: null,
      description: '',
      chapters: [],
      variants: [this.firstVariant(kind, `v-${book.seq}`)],
    };
    this.setBook(projectId, { ...book, entries: [...book.entries, entry] });
    this.patchView(projectId, { kind, entryId: id, variantId: null });
  }

  importSubjects(projectId: number, kbIds: string[]): void {
    const subjects = this.subjectsOf(projectId).filter((subject) => kbIds.includes(subject.kbId));
    let book = this.bookOf(projectId);
    for (const subject of subjects) {
      book = nextSeq(book);
      const variant = this.firstVariant(subject.kind, `v-${book.seq}`);
      const entry = entryFromSubject(`e-${book.seq}`, subject, variant, lookText(subject));
      const ready = mapVariant(
        entry,
        variant.id,
        this.withPrompt.bind(this, projectId, book, entry),
      );
      book = { ...book, entries: [...book.entries, ready] };
    }
    this.setBook(projectId, book);
  }

  renameEntry(projectId: number, entryId: string, name: string): void {
    const clean = name.trim();
    if (clean) {
      this.changeEntry(projectId, entryId, (entry) => ({ ...entry, name: clean }));
    }
  }

  setDescription(projectId: number, entryId: string, description: string): void {
    this.changeEntry(projectId, entryId, (entry) => ({ ...entry, description }));
  }

  removeEntry(projectId: number, entryId: string): void {
    this.updateBook(projectId, (book) => ({
      ...book,
      entries: book.entries.filter((entry) => entry.id !== entryId),
    }));
  }

  addVariant(projectId: number, entryId: string): void {
    const name = this.language.translate('lookbook.new.variant');
    const book = nextSeq(this.bookOf(projectId));
    const variantId = `v-${book.seq}`;
    this.setBook(
      projectId,
      mapEntry(book, entryId, (entry) => ({
        ...entry,
        variants: [...entry.variants, blankVariant(variantId, name)],
      })),
    );
    this.patchView(projectId, { entryId, variantId });
  }

  renameVariant(projectId: number, entryId: string, variantId: string, name: string): void {
    const clean = name.trim();
    if (clean) {
      this.changeVariant(projectId, entryId, variantId, (variant) =>
        variant.base ? variant : { ...variant, name: clean },
      );
    }
  }

  setVariantDescription(
    projectId: number,
    entryId: string,
    variantId: string,
    description: string,
  ): void {
    this.changeVariant(projectId, entryId, variantId, (variant) =>
      variant.base ? variant : { ...variant, description },
    );
  }

  setVariantPrompt(projectId: number, entryId: string, variantId: string, prompt: string): void {
    this.changeVariant(projectId, entryId, variantId, (variant) => ({ ...variant, prompt }));
  }

  buildPrompt(projectId: number, entryId: string, variantId: string): void {
    const book = this.bookOf(projectId);
    this.changeEntry(projectId, entryId, (entry) =>
      mapVariant(entry, variantId, this.withPrompt.bind(this, projectId, book, entry)),
    );
  }

  ensurePrompt(projectId: number, entryId: string, variantId: string): void {
    const target = findTarget(this.bookOf(projectId), entryId, variantId);
    if (target && !target.variant.prompt.trim()) {
      this.buildPrompt(projectId, entryId, variantId);
    }
  }

  removeVariant(projectId: number, entryId: string, variantId: string): void {
    this.changeEntry(projectId, entryId, (entry) => ({
      ...entry,
      variants: entry.variants.filter((variant) => variant.base || variant.id !== variantId),
    }));
  }

  private withPrompt(
    projectId: number,
    book: LookbookBook,
    entry: LookbookEntry,
    variant: LookbookVariant,
  ): LookbookVariant {
    const group = book.groups.find((item) => item.id === entry.groupId) ?? null;
    const values = {
      ...this.prompts.styleValuesOf(this.artStyleOf(projectId)),
      ...promptValuesOf(entry, variant, group),
    };
    return { ...variant, prompt: this.prompts.render(promptKindOf(entry, variant), values) };
  }

  private firstVariant(kind: LookbookKind, id: string): LookbookVariant {
    const base = kindDef(kind).base;
    return base
      ? blankVariant(id, this.language.translate(base.nameKey), true)
      : blankVariant(id, this.language.translate('lookbook.variant.default'));
  }

  private artStyleOf(projectId: number): string {
    return this.projects.projectById(projectId)?.artStyle ?? this.prompts.defaultStyleId();
  }

  private novelOf(projectId: number): number | null {
    return this.projects.projectById(projectId)?.novelId ?? null;
  }

  private knowledgeOf(projectId: number): NovelKnowledge | null {
    const novelId = this.novelOf(projectId);
    if (novelId === null) {
      return null;
    }
    const lang = this.knowledge.defaultLangOf(novelId);
    return this.knowledge.isLoaded(novelId, lang) ? this.knowledge.of(novelId, lang) : null;
  }

  private changeEntry(
    projectId: number,
    entryId: string,
    change: (entry: LookbookEntry) => LookbookEntry,
  ): void {
    this.updateBook(projectId, (book) => mapEntry(book, entryId, change));
  }

  private changeVariant(
    projectId: number,
    entryId: string,
    variantId: string,
    change: (variant: LookbookVariant) => LookbookVariant,
  ): void {
    this.changeEntry(projectId, entryId, (entry) => mapVariant(entry, variantId, change));
  }

  private updateBook(projectId: number, change: (book: LookbookBook) => LookbookBook): void {
    this.setBook(projectId, change(this.bookOf(projectId)));
  }

  private setBook(projectId: number, book: LookbookBook): void {
    if (this.isLoaded(projectId)) {
      this.edits.set(projectId, this.editsOf(projectId) + 1);
      this.books.update((books) => ({ ...books, [projectId]: book }));
      this.queueSave(projectId);
    }
  }

  private loadBook(projectId: number): Promise<void> {
    if (this.isLoaded(projectId)) {
      return Promise.resolve();
    }
    const pending = this.loads.get(projectId) ?? this.fetchBook(projectId);
    this.loads.set(projectId, pending);
    return pending;
  }

  private async fetchBook(projectId: number): Promise<void> {
    try {
      const book = await this.store.get(projectId);
      this.books.update((books) => ({ ...books, [projectId]: book ?? emptyBook() }));
    } catch (cause) {
      this.fail('lookbook.toast.loadFailed', cause);
    } finally {
      this.loads.delete(projectId);
    }
  }

  private onLookbookChanged(payload: LookbookChangedPayload): void {
    void this.reload(payload.projectId);
  }

  private editsOf(projectId: number): number {
    return this.edits.get(projectId) ?? 0;
  }

  private async fetchFresh(projectId: number): Promise<LookbookBook | null> {
    try {
      return (await this.store.get(projectId)) ?? emptyBook();
    } catch (cause) {
      this.fail('lookbook.toast.loadFailed', cause);
      return null;
    }
  }

  private queueSave(projectId: number): void {
    const previous = this.saves.get(projectId) ?? Promise.resolve();
    const next = previous.then(this.flushBook.bind(this, projectId));
    this.saves.set(projectId, next);
    void next.then(this.settleSave.bind(this, projectId, next));
  }

  private settleSave(projectId: number, settled: Promise<void>): void {
    if (this.saves.get(projectId) === settled) {
      this.saves.delete(projectId);
    }
  }

  private async flushBook(projectId: number): Promise<void> {
    try {
      await this.store.save(projectId, this.bookOf(projectId));
      this.context.markSaved(projectId);
    } catch (cause) {
      this.fail('lookbook.toast.saveFailed', cause);
    }
  }

  private reset(): void {
    this.books.set({});
    this.views.set({});
    this.loads.clear();
    this.saves.clear();
    this.edits.clear();
  }

  private patchView(projectId: number, patch: Partial<LookbookView>): void {
    this.views.update((views) => ({
      ...views,
      [projectId]: { ...(views[projectId] ?? DEFAULT_VIEW), ...patch },
    }));
  }
}
