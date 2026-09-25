import { computed, inject, Injectable, signal } from '@angular/core';
import { LibraryContextService } from '@services/library-context.service';
import { LibraryStoreService } from '@services/library-store.service';
import { AssetCheck, AssetPatch, AssetUploadInput } from '@services/models/library.models';
import { LibraryImage } from '@services/models/library.models';
import { watchWorkspacePath, WorkspaceContextService } from '@services/workspace-context.service';
import { noop } from '@shared/utils/noop';

import { LibraryGrid } from './library.grid';
import { ImageViewMode } from './library.images.models';
import { filterImages } from './library.images.rules';
import { LibraryService } from './library.service';

const GRID_SIZE_STORAGE_KEY = 'ds.lb.images.grid-size';
const GRID_RATIO_STORAGE_KEY = 'ds.lb.images.grid-ratio';

@Injectable({ providedIn: 'root' })
export class LibraryImageService {
  private readonly store = inject(LibraryStoreService);
  private readonly context = inject(LibraryContextService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly library = inject(LibraryService);
  private readonly cache = this.context.images;
  private readonly grid = new LibraryGrid(GRID_SIZE_STORAGE_KEY, GRID_RATIO_STORAGE_KEY);
  private uploadQueue: Promise<void> = Promise.resolve();

  readonly items = this.cache.items;
  readonly loaded = this.cache.loaded;
  readonly loading = this.cache.loading;
  readonly error = this.cache.error;
  readonly selectedId = signal<number | null>(null);
  readonly query = signal('');
  readonly viewMode = this.library.viewMode;
  readonly gridSize = this.grid.size;
  readonly gridRatio = this.grid.ratio;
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

  pick(): Promise<string[]> {
    return this.store.pick('image');
  }

  inspect(paths: string[]): Promise<AssetCheck[]> {
    return this.store.inspect('image', paths);
  }

  upload(path: string, input: AssetUploadInput): Promise<LibraryImage> {
    const task = this.uploadQueue.then(this.uploadOne.bind(this, path, input));
    this.uploadQueue = task.then(noop, noop);
    return task;
  }

  async update(id: number, patch: AssetPatch): Promise<LibraryImage> {
    const image = await this.store.update<LibraryImage>('image', id, patch);
    this.cache.replace(image);
    await this.library.refreshTaxonomy();
    return image;
  }

  async remove(ids: number[]): Promise<number> {
    const count = await this.store.remove('image', ids);
    const deleted = new Set(ids);
    this.cache.removeIds(deleted);
    this.context.imageThumbs.drop(deleted);
    const selected = this.selectedId();
    if (selected !== null && deleted.has(selected)) {
      this.selectedId.set(null);
    }
    await this.library.refreshTaxonomy();
    return count;
  }

  thumb(id: number): string | null {
    return this.context.imageThumbs.get(id);
  }

  read(id: number): Promise<string> {
    return this.store.imageRead(id);
  }

  select(id: number | null): void {
    this.selectedId.set(id);
  }

  setViewMode(value: ImageViewMode): void {
    this.library.setViewMode(value);
  }

  setGridSize(value: number): void {
    this.grid.setSize(value);
  }

  setGridRatio(value: string): void {
    this.grid.setRatio(value);
  }

  private async uploadOne(path: string, input: AssetUploadInput): Promise<LibraryImage> {
    const image = await this.store.upload<LibraryImage>('image', path, input);
    this.cache.prepend(image);
    await this.library.refreshTaxonomy();
    return image;
  }

  private resetView(): void {
    this.selectedId.set(null);
    this.query.set('');
  }

  private findSelected(): LibraryImage | null {
    const id = this.selectedId();
    return id === null ? null : (this.cache.find(id) ?? null);
  }

  private buildVisible(): LibraryImage[] {
    return filterImages(this.items(), {
      query: this.query(),
      collection: this.library.filterCollection(),
      tags: this.library.filterTags(),
    });
  }
}
