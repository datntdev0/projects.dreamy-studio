import { inject, Injectable, signal } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { LookbookStoreService } from './lookbook-store.service';
import { emptyBook, LookbookBook } from './models/lookbook.models';
import { toProjectError } from './models/project.models';
import { watchWorkspacePath, WorkspaceContextService } from './workspace-context.service';

interface LookbookChangedPayload {
  projectId: number;
}

const EMPTY_BOOK = emptyBook();
const LOOKBOOK_CHANGED_EVENT = 'lookbook-changed';
const MAX_RELOAD_ATTEMPTS = 3;

@Injectable({ providedIn: 'root' })
export class LookbookContextService {
  private readonly ipc = inject(DesktopIpcService);
  private readonly store = inject(LookbookStoreService);
  private readonly language = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly books = signal<Record<number, LookbookBook>>({});
  private readonly revisions = signal<Record<number, number>>({});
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

  isLoaded(projectId: number): boolean {
    return this.books()[projectId] !== undefined;
  }

  bookOf(projectId: number): LookbookBook {
    return this.books()[projectId] ?? EMPTY_BOOK;
  }

  revisionOf(projectId: number): number {
    return this.revisions()[projectId] ?? 0;
  }

  load(projectId: number): Promise<void> {
    if (this.isLoaded(projectId)) {
      return Promise.resolve();
    }
    const pending = this.loads.get(projectId) ?? this.fetchBook(projectId);
    this.loads.set(projectId, pending);
    return pending;
  }

  async reload(projectId: number): Promise<void> {
    for (let attempt = 0; this.isLoaded(projectId) && attempt < MAX_RELOAD_ATTEMPTS; attempt++) {
      await this.saves.get(projectId);
      const stamp = this.editsOf(projectId);
      const book = await this.fetchFresh(projectId);
      if (book && stamp === this.editsOf(projectId) && !this.saves.has(projectId)) {
        this.putBook(projectId, book);
        this.markSaved(projectId);
        return;
      }
    }
  }

  setBook(projectId: number, book: LookbookBook): void {
    if (this.isLoaded(projectId)) {
      this.edits.set(projectId, this.editsOf(projectId) + 1);
      this.putBook(projectId, book);
      this.queueSave(projectId);
    }
  }

  async clear(projectId: number): Promise<void> {
    await this.load(projectId);
    await this.saves.get(projectId);
    const book: LookbookBook = { ...this.bookOf(projectId), groups: [], entries: [] };
    await this.store.save(projectId, book);
    this.putBook(projectId, book);
    this.markSaved(projectId);
  }

  fail(key: LanguageKey, cause: unknown): void {
    const detail = toProjectError(cause).detail;
    this.toasts.show(`${this.language.translate(key)} ${detail}`.trim(), 'danger');
  }

  private async fetchBook(projectId: number): Promise<void> {
    try {
      this.putBook(projectId, (await this.store.get(projectId)) ?? emptyBook());
    } catch (cause) {
      this.fail('lookbook.toast.loadFailed', cause);
    } finally {
      this.loads.delete(projectId);
    }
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
      this.markSaved(projectId);
    } catch (cause) {
      this.fail('lookbook.toast.saveFailed', cause);
    }
  }

  private onLookbookChanged(payload: LookbookChangedPayload): void {
    void this.reload(payload.projectId);
  }

  private editsOf(projectId: number): number {
    return this.edits.get(projectId) ?? 0;
  }

  private putBook(projectId: number, book: LookbookBook): void {
    this.books.update((books) => ({ ...books, [projectId]: book }));
  }

  private markSaved(projectId: number): void {
    this.revisions.update((revisions) => ({
      ...revisions,
      [projectId]: (revisions[projectId] ?? 0) + 1,
    }));
  }

  private reset(): void {
    this.books.set({});
    this.revisions.set({});
    this.loads.clear();
    this.saves.clear();
    this.edits.clear();
  }
}
