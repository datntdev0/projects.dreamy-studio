import { inject, Injectable, signal } from '@angular/core';

import { Audiobook, AudiobookConfig, AudiobookView, AudioStats } from './models/audiobook.models';
import { bookAudioStats, emptyView, MixSettings } from './models/audiobook.models';
import { normalizeBook, putMix, putUnit, UnitAudio } from './models/audiobook.models';
import { ProjectError, toProjectError } from './models/project.models';
import { AudiobookStoreService } from './production-audiobook-store.service';
import { ProjectContextService } from './project-context.service';
import { watchWorkspacePath, WorkspaceContextService } from './workspace-context.service';

export type AudiobookPersistKind = 'config' | 'mix';

export interface AudiobookCommit {
  persist: AudiobookPersistKind;
  progress: boolean;
}

function configOf(book: Audiobook): AudiobookConfig {
  return { voices: book.voices };
}

@Injectable({ providedIn: 'root' })
export class AudiobookContextService {
  private readonly store = inject(AudiobookStoreService);
  private readonly projects = inject(ProjectContextService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly books = signal<Record<number, Audiobook>>({});
  private readonly views = signal<Record<number, AudiobookView>>({});
  private readonly loadedIds = signal<Record<number, true>>({});
  private readonly busy = signal(false);
  private readonly failure = signal<ProjectError | null>(null);
  private readonly chains = new Map<number, Promise<void>>();

  readonly loading = this.busy.asReadonly();
  readonly error = this.failure.asReadonly();

  constructor() {
    watchWorkspacePath(this.workspace.current, this.reset.bind(this));
  }

  isLoaded(projectId: number): boolean {
    return this.loadedIds()[projectId] === true;
  }

  bookOf(projectId: number): Audiobook | null {
    return this.books()[projectId] ?? null;
  }

  viewOf(projectId: number): AudiobookView {
    return this.views()[projectId] ?? emptyView();
  }

  statsOf(projectId: number): AudioStats | null {
    const book = this.bookOf(projectId);
    return book ? bookAudioStats(book) : null;
  }

  patchView(projectId: number, patch: Partial<AudiobookView>): void {
    this.views.set({ ...this.views(), [projectId]: { ...this.viewOf(projectId), ...patch } });
  }

  storeBook(projectId: number, book: Audiobook): void {
    this.books.set({ ...this.books(), [projectId]: book });
  }

  async load(projectId: number): Promise<void> {
    this.busy.set(true);
    this.failure.set(null);
    try {
      const stored = await this.store.audiobookGet(projectId);
      this.storeBook(projectId, normalizeBook(stored));
      this.loadedIds.set({ ...this.loadedIds(), [projectId]: true });
    } catch (cause) {
      this.failure.set(toProjectError(cause));
    } finally {
      this.busy.set(false);
    }
  }

  async ensureLoaded(projectId: number): Promise<void> {
    if (!this.isLoaded(projectId)) {
      await this.load(projectId);
    }
  }

  async reload(projectId: number): Promise<void> {
    if (this.isLoaded(projectId)) {
      await this.flush(projectId);
      await this.load(projectId);
    }
  }

  flush(projectId: number): Promise<void> {
    return this.chains.get(projectId) ?? Promise.resolve();
  }

  commit(projectId: number, book: Audiobook, options: AudiobookCommit): void {
    this.storeBook(projectId, book);
    void this.enqueue(projectId, this.persist.bind(this, projectId, book, options));
  }

  refreshUnit(projectId: number, unitId: string): Promise<void> {
    return this.enqueue(projectId, this.fetchUnit.bind(this, projectId, unitId));
  }

  reset(): void {
    this.books.set({});
    this.views.set({});
    this.loadedIds.set({});
    this.chains.clear();
    this.busy.set(false);
    this.failure.set(null);
  }

  private enqueue(projectId: number, task: () => Promise<void>): Promise<void> {
    const previous = this.chains.get(projectId) ?? Promise.resolve();
    const next = previous.then(task);
    this.chains.set(projectId, next);
    return next;
  }

  private async persist(
    projectId: number,
    book: Audiobook,
    options: AudiobookCommit,
  ): Promise<void> {
    try {
      await this.write(projectId, book, options.persist);
      if (options.progress) {
        await this.projects.refreshModules(projectId);
      }
    } catch (cause) {
      this.failure.set(toProjectError(cause));
    }
  }

  private async write(
    projectId: number,
    book: Audiobook,
    persist: AudiobookPersistKind,
  ): Promise<void> {
    if (persist === 'config') {
      await this.store.audiobookConfigSave(projectId, configOf(book));
    } else {
      await this.writeMix(projectId, book.mix);
    }
  }

  private async writeMix(projectId: number, mix: MixSettings): Promise<void> {
    const saved = await this.store.audiobookMixSave(projectId, mix);
    const book = this.bookOf(projectId);
    if (book && saved && book.mix === mix) {
      this.storeBook(projectId, putMix(book, saved));
    }
  }

  private async fetchUnit(projectId: number, unitId: string): Promise<void> {
    try {
      const unit = await this.store.audiobookUnitGet(projectId, unitId);
      this.mergeUnit(projectId, unitId, unit);
    } catch (cause) {
      this.failure.set(toProjectError(cause));
    }
  }

  private mergeUnit(projectId: number, unitId: string, unit: UnitAudio): void {
    const book = this.bookOf(projectId);
    if (book && unit) {
      this.storeBook(projectId, putUnit(book, unitId, { audio: unit.audio, meta: unit.meta }));
    }
  }
}
