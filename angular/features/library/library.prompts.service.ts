import { computed, inject, Injectable, signal } from '@angular/core';
import { LibraryContextService } from '@services/library-context.service';
import { LibraryStoreService } from '@services/library-store.service';
import { LibraryPrompt, PromptCreateInput, PromptPatch } from '@services/models/library.models';
import { watchWorkspacePath, WorkspaceContextService } from '@services/workspace-context.service';

import { filterPrompts } from './library.prompts.rules';
import { LibraryService } from './library.service';

@Injectable({ providedIn: 'root' })
export class LibraryPromptService {
  private readonly store = inject(LibraryStoreService);
  private readonly context = inject(LibraryContextService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly library = inject(LibraryService);
  private readonly cache = this.context.prompts;

  readonly items = this.cache.items;
  readonly loaded = this.cache.loaded;
  readonly loading = this.cache.loading;
  readonly error = this.cache.error;
  readonly selectedId = signal<number | null>(null);
  readonly query = signal('');
  readonly selected = computed(this.findSelected.bind(this));
  readonly visible = computed(this.buildVisible.bind(this));

  constructor() {
    void this.cache.ensureLoaded();
    watchWorkspacePath(this.workspace.current, this.resetView.bind(this));
  }

  ensureLoaded(): Promise<void> {
    return this.cache.ensureLoaded();
  }

  load(): Promise<void> {
    return this.cache.load();
  }

  async create(input: PromptCreateInput): Promise<LibraryPrompt> {
    const prompt = await this.store.promptCreate(input);
    this.cache.prepend(prompt);
    await this.library.refreshTaxonomy();
    return prompt;
  }

  async update(id: number, patch: PromptPatch): Promise<LibraryPrompt> {
    const prompt = await this.store.promptUpdate(id, patch);
    this.cache.replace(prompt);
    await this.library.refreshTaxonomy();
    return prompt;
  }

  async remove(ids: number[]): Promise<number> {
    const count = await this.store.remove('prompt', ids);
    const deleted = new Set(ids);
    this.cache.removeIds(deleted);
    if (this.selectedId() !== null && deleted.has(this.selectedId() as number))
      this.selectedId.set(null);
    await this.library.refreshTaxonomy();
    return count;
  }

  select(id: number | null): void {
    this.selectedId.set(id);
  }

  async copy(id: number): Promise<boolean> {
    const prompt = this.cache.find(id);
    if (!prompt) return false;
    try {
      await navigator.clipboard.writeText(prompt.text);
      return true;
    } catch {
      return false;
    }
  }

  private resetView(): void {
    this.selectedId.set(null);
    this.query.set('');
  }

  private findSelected(): LibraryPrompt | null {
    const id = this.selectedId();
    return id === null ? null : (this.cache.find(id) ?? null);
  }

  private buildVisible(): LibraryPrompt[] {
    return filterPrompts(this.items(), {
      query: this.query(),
      collection: this.library.filterCollection(),
      tags: this.library.filterTags(),
    });
  }
}
