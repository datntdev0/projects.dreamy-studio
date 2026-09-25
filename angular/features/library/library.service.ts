import { computed, inject, Injectable, signal } from '@angular/core';
import { TabsService } from '@layout/tabs.service';
import { LibraryContextService } from '@services/library-context.service';
import { LibraryStoreService } from '@services/library-store.service';
import { CollectionInput, CollectionPatch } from '@services/models/library.models';
import { LibraryCollection, LibraryKind, LibraryTag } from '@services/models/library.models';
import { watchWorkspacePath, WorkspaceContextService } from '@services/workspace-context.service';

import { CollectionFilter, TaxonomySelection } from './library.models';
import { hasCollectionName, searchTags, sortTags } from './library.rules';

const VIEW_STORAGE_KEY = 'ds.lb.view';

function readViewMode(): 'grid' | 'list' {
  try {
    return localStorage.getItem(VIEW_STORAGE_KEY) === 'list' ? 'list' : 'grid';
  } catch {
    return 'grid';
  }
}

function storeViewMode(value: 'grid' | 'list'): void {
  try {
    localStorage.setItem(VIEW_STORAGE_KEY, value);
  } catch {
    return;
  }
}

function withoutFilterTag(tag: string, item: string): boolean {
  return item !== tag;
}

function isKnownTag(known: Set<string>, tag: string): boolean {
  return known.has(tag);
}

function tagName(item: LibraryTag): string {
  return item.tag;
}

function hasTag(tag: string, item: LibraryTag): boolean {
  return item.tag === tag;
}

function hasId(id: number, collection: LibraryCollection): boolean {
  return collection.id === id;
}

@Injectable({ providedIn: 'root' })
export class LibraryService {
  private readonly store = inject(LibraryStoreService);
  private readonly context = inject(LibraryContextService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly tabs = inject(TabsService);
  private readonly rawSelection = signal<TaxonomySelection | null>(null);
  private readonly rawFilterCollection = signal<CollectionFilter>(null);
  private readonly rawFilterTags = signal<string[]>([]);

  readonly collections = this.context.collections;
  readonly summary = this.context.summary;
  readonly loaded = this.context.taxonomyLoaded;
  readonly loading = this.context.taxonomyLoading;
  readonly error = this.context.taxonomyError;
  readonly tags = computed(this.buildTags.bind(this));
  readonly taxonomySelection = computed(this.buildSelection.bind(this));
  readonly taxonomyQuery = signal('');
  readonly viewMode = signal<'grid' | 'list'>(readViewMode());
  readonly filterCollection = computed(this.buildFilterCollection.bind(this));
  readonly filterTags = computed(this.buildFilterTags.bind(this));
  readonly visibleTags = computed(this.buildVisibleTags.bind(this));
  readonly filtersActive = computed(this.buildFiltersActive.bind(this));

  constructor() {
    watchWorkspacePath(this.workspace.current, this.resetView.bind(this));
  }

  ensureLoaded(): Promise<void> {
    return this.context.ensureTaxonomy();
  }

  load(): Promise<void> {
    return this.context.loadTaxonomy();
  }

  async createCollection(input: CollectionInput): Promise<LibraryCollection> {
    const created = await this.store.collectionCreate(input);
    this.context.addCollection(created);
    await this.context.refreshSummary();
    return created;
  }

  async updateCollection(id: number, patch: CollectionPatch): Promise<LibraryCollection> {
    const updated = await this.store.collectionUpdate(id, patch);
    this.context.replaceCollection(updated);
    return updated;
  }

  async deleteCollection(id: number): Promise<number> {
    const count = await this.store.collectionDelete(id);
    this.context.removeCollection(id);
    await this.context.refreshSummary();
    this.context.invalidateAssets();
    return count;
  }

  async renameTag(from: string, to: string): Promise<LibraryTag> {
    const result = await this.store.tagRename(from, to);
    await this.applyTagChange({ kind: 'tag', id: result.tag });
    return result;
  }

  async mergeTag(from: string, into: string): Promise<LibraryTag> {
    const result = await this.store.tagMerge(from, into);
    await this.applyTagChange({ kind: 'tag', id: result.tag });
    return result;
  }

  async deleteTag(tag: string): Promise<number> {
    const count = await this.store.tagDelete(tag);
    await this.applyTagChange(null);
    return count;
  }

  collectionById(id: number): LibraryCollection | undefined {
    return this.collections().find(hasId.bind(null, id));
  }

  select(selection: TaxonomySelection | null): void {
    this.rawSelection.set(selection);
  }

  selectCollection(id: number): void {
    this.select({ kind: 'col', id });
  }

  selectTag(tag: string): void {
    this.select({ kind: 'tag', id: tag });
  }

  setTaxonomyQuery(query: string): void {
    this.taxonomyQuery.set(query);
  }

  isDuplicateCollection(name: string, exceptId?: number): boolean {
    return hasCollectionName(this.collections(), name, exceptId);
  }

  refreshSummary(): Promise<void> {
    return this.context.refreshSummary();
  }

  refreshTaxonomy(): Promise<void> {
    return this.context.loadTaxonomy();
  }

  toggleFilterTag(tag: string): void {
    const tags = this.filterTags();
    this.rawFilterTags.set(
      tags.includes(tag) ? tags.filter(withoutFilterTag.bind(null, tag)) : [...tags, tag],
    );
  }

  setFilterCollection(value: CollectionFilter): void {
    this.rawFilterCollection.set(value);
  }

  setViewMode(value: 'grid' | 'list'): void {
    this.viewMode.set(value);
    storeViewMode(value);
  }

  clearFilters(): void {
    this.rawFilterCollection.set(null);
    this.rawFilterTags.set([]);
  }

  viewTag(kind: LibraryKind, tag: string): void {
    this.rawFilterTags.set([tag]);
    if (kind === 'sound') this.tabs.openSounds();
    else if (kind === 'video') this.tabs.openVideos();
    else if (kind === 'prompt') this.tabs.openPrompts();
    else if (kind === 'voice') this.tabs.openVoices();
    else this.tabs.openImages();
  }

  private async applyTagChange(selection: TaxonomySelection | null): Promise<void> {
    await this.context.refreshTags();
    this.rawSelection.set(selection);
    this.context.invalidateAssets();
  }

  private resetView(): void {
    this.rawSelection.set(null);
    this.taxonomyQuery.set('');
    this.clearFilters();
  }

  private buildTags(): LibraryTag[] {
    return sortTags(this.context.tags());
  }

  private buildVisibleTags(): LibraryTag[] {
    return searchTags(this.tags(), this.taxonomyQuery());
  }

  private buildSelection(): TaxonomySelection | null {
    const selected = this.rawSelection();
    if (!selected) return null;
    const exists =
      selected.kind === 'col'
        ? this.collections().some(hasId.bind(null, Number(selected.id)))
        : this.tags().some(hasTag.bind(null, String(selected.id)));
    return exists ? selected : null;
  }

  private buildFilterCollection(): CollectionFilter {
    const collection = this.rawFilterCollection();
    if (typeof collection === 'number' && !this.collections().some(hasId.bind(null, collection)))
      return null;
    return collection;
  }

  private buildFilterTags(): string[] {
    const known = new Set(this.tags().map(tagName));
    return this.rawFilterTags().filter(isKnownTag.bind(null, known));
  }

  private buildFiltersActive(): boolean {
    return this.filterCollection() !== null || this.filterTags().length > 0;
  }
}
