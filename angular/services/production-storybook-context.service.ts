import { inject, Injectable, signal } from '@angular/core';
import { withoutKeys } from '@shared/utils/collection';

import { ProjectError, toProjectError } from './models/project.models';
import { emptyStorybookView, Storybook, StorybookChapter } from './models/storybook.models';
import { StorybookView } from './models/storybook.models';
import { StorybookStoreService } from './production-storybook-store.service';
import { ProjectContextService } from './project-context.service';
import { watchWorkspacePath, WorkspaceContextService } from './workspace-context.service';

@Injectable({ providedIn: 'root' })
export class StorybookContextService {
  private readonly store = inject(StorybookStoreService);
  private readonly projects = inject(ProjectContextService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly books = signal<Record<number, Storybook>>({});
  private readonly views = signal<Record<number, StorybookView>>({});
  private readonly busy = signal<Record<number, true>>({});
  private readonly failure = signal<ProjectError | null>(null);

  readonly error = this.failure.asReadonly();

  constructor() {
    watchWorkspacePath(this.workspace.current, this.reset.bind(this));
  }

  bookOf(projectId: number): Storybook | null {
    return this.books()[projectId] ?? null;
  }

  viewOf(projectId: number): StorybookView {
    return this.views()[projectId] ?? emptyStorybookView();
  }

  isLoading(projectId: number): boolean {
    return this.busy()[projectId] === true;
  }

  patchView(projectId: number, patch: Partial<StorybookView>): void {
    this.views.set({ ...this.views(), [projectId]: { ...this.viewOf(projectId), ...patch } });
  }

  replaceChapter(projectId: number, chapter: StorybookChapter): void {
    const book = this.bookOf(projectId);
    if (book) {
      const chapters = book.chapters.map((item) => (item.id === chapter.id ? chapter : item));
      this.books.set({ ...this.books(), [projectId]: { ...book, chapters } });
    }
  }

  async ensureLoaded(projectId: number): Promise<void> {
    if (!this.bookOf(projectId) && !this.isLoading(projectId)) {
      await this.load(projectId);
    }
  }

  async reload(projectId: number): Promise<void> {
    if (this.bookOf(projectId)) {
      await this.load(projectId);
    }
  }

  async delete(projectId: number): Promise<void> {
    const loaded = this.bookOf(projectId) !== null;
    await this.store.storybookDelete(projectId);
    this.forget(projectId);
    if (loaded) {
      await this.load(projectId);
    }
    await this.projects.refreshModules(projectId);
  }

  async load(projectId: number): Promise<void> {
    this.busy.set({ ...this.busy(), [projectId]: true });
    this.failure.set(null);
    try {
      const book = await this.store.storybookGet(projectId);
      this.books.set({ ...this.books(), [projectId]: book });
    } catch (cause) {
      this.failure.set(toProjectError(cause));
    } finally {
      this.busy.set(withoutKeys(this.busy(), new Set([projectId])));
    }
  }

  reset(): void {
    this.books.set({});
    this.views.set({});
    this.busy.set({});
    this.failure.set(null);
  }

  private forget(projectId: number): void {
    const ids = new Set([projectId]);
    this.books.set(withoutKeys(this.books(), ids));
    this.views.set(withoutKeys(this.views(), ids));
  }
}
