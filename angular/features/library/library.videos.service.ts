import { computed, inject, Injectable, signal } from '@angular/core';
import { LibraryContextService } from '@services/library-context.service';
import { LibraryStoreService } from '@services/library-store.service';
import { AssetCheck, AssetPatch, AssetUploadInput } from '@services/models/library.models';
import { LibraryVideo } from '@services/models/library.models';
import { watchWorkspacePath, WorkspaceContextService } from '@services/workspace-context.service';
import { noop } from '@shared/utils/noop';

import { LibraryGrid } from './library.grid';
import { LibraryService } from './library.service';
import { filterVideos } from './library.videos.rules';

const GRID_SIZE_STORAGE_KEY = 'ds.lb.videos.grid-size';
const GRID_RATIO_STORAGE_KEY = 'ds.lb.videos.grid-ratio';

@Injectable({ providedIn: 'root' })
export class LibraryVideoService {
  private readonly store = inject(LibraryStoreService);
  private readonly context = inject(LibraryContextService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly library = inject(LibraryService);
  private readonly cache = this.context.videos;
  private readonly grid = new LibraryGrid(GRID_SIZE_STORAGE_KEY, GRID_RATIO_STORAGE_KEY);
  private uploadQueue: Promise<void> = Promise.resolve();

  readonly items = this.cache.items;
  readonly loaded = this.cache.loaded;
  readonly loading = this.cache.loading;
  readonly error = this.cache.error;
  readonly selectedId = signal<number | null>(null);
  readonly query = signal('');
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
    return this.store.pick('video');
  }

  inspect(paths: string[]): Promise<AssetCheck[]> {
    return this.store.inspect('video', paths);
  }

  upload(path: string, input: AssetUploadInput): Promise<LibraryVideo> {
    const task = this.uploadQueue.then(this.uploadOne.bind(this, path, input));
    this.uploadQueue = task.then(noop, noop);
    return task;
  }

  async update(id: number, patch: AssetPatch): Promise<LibraryVideo> {
    const video = await this.store.update<LibraryVideo>('video', id, patch);
    this.cache.replace(video);
    await this.library.refreshTaxonomy();
    return video;
  }

  async remove(ids: number[]): Promise<number> {
    const count = await this.store.remove('video', ids);
    const deleted = new Set(ids);
    this.cache.removeIds(deleted);
    this.context.videoPosters.drop(deleted);
    const selected = this.selectedId();
    if (selected !== null && deleted.has(selected)) this.selectedId.set(null);
    await this.library.refreshTaxonomy();
    return count;
  }

  poster(id: number): string | null {
    const posters = this.context.videoPosters;
    return this.cache.find(id)?.hasPoster ? posters.get(id) : posters.peek(id);
  }

  source(id: number): string {
    return this.store.videoSource(id);
  }

  select(id: number | null): void {
    this.selectedId.set(id);
  }

  setGridSize(value: number): void {
    this.grid.setSize(value);
  }

  setGridRatio(value: string): void {
    this.grid.setRatio(value);
  }

  private async uploadOne(path: string, input: AssetUploadInput): Promise<LibraryVideo> {
    const video = await this.store.upload<LibraryVideo>('video', path, input);
    this.cache.prepend(video);
    await this.library.refreshTaxonomy();
    return video;
  }

  private resetView(): void {
    this.selectedId.set(null);
    this.query.set('');
  }

  private findSelected(): LibraryVideo | null {
    const id = this.selectedId();
    return id === null ? null : (this.cache.find(id) ?? null);
  }

  private buildVisible(): LibraryVideo[] {
    return filterVideos(this.items(), {
      query: this.query(),
      collection: this.library.filterCollection(),
      tags: this.library.filterTags(),
    });
  }
}
