import { computed, inject, Injectable, signal } from '@angular/core';
import { LibraryMediaCache } from '@services/caches/library-cache';
import { LibraryContextService } from '@services/library-context.service';
import { LibraryStoreService } from '@services/library-store.service';
import { AssetCheck, AssetPatch, AssetUploadInput } from '@services/models/library.models';
import { LibrarySound } from '@services/models/library.models';
import { watchWorkspacePath, WorkspaceContextService } from '@services/workspace-context.service';
import { noop } from '@shared/utils/noop';

import { LibraryService } from './library.service';
import { decodePeaks } from './library.sounds.audio';
import { LibrarySoundPlayer } from './library.sounds.player';
import { filterSounds } from './library.sounds.rules';

@Injectable({ providedIn: 'root' })
export class LibrarySoundService {
  private readonly store = inject(LibraryStoreService);
  private readonly context = inject(LibraryContextService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly library = inject(LibraryService);
  private readonly player = inject(LibrarySoundPlayer);
  private readonly cache = this.context.sounds;
  private readonly peakCache = new LibraryMediaCache<Uint8Array>(this.fetchPeaks.bind(this));
  private uploadQueue: Promise<void> = Promise.resolve();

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

  pick(): Promise<string[]> {
    return this.store.pick('sound');
  }

  inspect(paths: string[]): Promise<AssetCheck[]> {
    return this.store.inspect('sound', paths);
  }

  upload(path: string, input: AssetUploadInput): Promise<LibrarySound> {
    const task = this.uploadQueue.then(this.uploadOne.bind(this, path, input));
    this.uploadQueue = task.then(noop, noop);
    return task;
  }

  async update(id: number, patch: AssetPatch): Promise<LibrarySound> {
    const sound = await this.store.update<LibrarySound>('sound', id, patch);
    this.cache.replace(sound);
    await this.library.refreshTaxonomy();
    return sound;
  }

  async remove(ids: number[]): Promise<number> {
    const count = await this.store.remove('sound', ids);
    const deleted = new Set(ids);
    this.cache.removeIds(deleted);
    this.peakCache.drop(deleted);
    if (this.selectedId() !== null && deleted.has(this.selectedId() as number))
      this.selectedId.set(null);
    if (this.player.currentId() !== null && deleted.has(this.player.currentId() as number))
      this.player.stop();
    await this.library.refreshTaxonomy();
    return count;
  }

  peaks(id: number): Uint8Array | null {
    return this.peakCache.get(id);
  }

  select(id: number | null): void {
    this.selectedId.set(id);
  }

  private async uploadOne(path: string, input: AssetUploadInput): Promise<LibrarySound> {
    const sound = await this.store.upload<LibrarySound>('sound', path, input);
    this.cache.prepend(sound);
    await this.library.refreshTaxonomy();
    return sound;
  }

  private async fetchPeaks(id: number): Promise<Uint8Array> {
    return decodePeaks(await this.store.soundPeaks(id));
  }

  private resetView(): void {
    this.peakCache.reset();
    this.selectedId.set(null);
    this.query.set('');
    this.player.stop();
  }

  private findSelected(): LibrarySound | null {
    const id = this.selectedId();
    return id === null ? null : (this.cache.find(id) ?? null);
  }

  private buildVisible(): LibrarySound[] {
    return filterSounds(this.items(), {
      query: this.query(),
      collection: this.library.filterCollection(),
      tags: this.library.filterTags(),
    });
  }
}
