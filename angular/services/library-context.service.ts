import { inject, Injectable, signal, untracked } from '@angular/core';
import { replaceById } from '@shared/utils/collection';

import { LibraryAssetCache, LibraryMediaCache } from './caches/library-cache';
import { LibraryStoreService } from './library-store.service';
import { KindCounts, LibraryCollection, LibraryError } from './models/library.models';
import { LibraryImage, LibraryPrompt, LibrarySound } from './models/library.models';
import { LibrarySummary, LibraryTag, LibraryVideo } from './models/library.models';
import { LibraryPronunciation, LibraryVoice, toLibraryError } from './models/library.models';
import { watchWorkspacePath, WorkspaceContextService } from './workspace-context.service';

const EMPTY_COUNTS: KindCounts = { image: 0, sound: 0, video: 0, prompt: 0, voice: 0 };
const EMPTY_SUMMARY: LibrarySummary = { assets: EMPTY_COUNTS, unfiled: EMPTY_COUNTS };

function noVoices(): LibraryVoice[] {
  return [];
}

function noPronunciations(): LibraryPronunciation[] {
  return [];
}

function withoutCollection(items: LibraryCollection[], id: number): LibraryCollection[] {
  const rows: LibraryCollection[] = [];
  for (const item of items) {
    if (item.id !== id) {
      rows.push(item);
    }
  }
  return rows;
}

@Injectable({ providedIn: 'root' })
export class LibraryContextService {
  private readonly store = inject(LibraryStoreService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly collectionRows = signal<LibraryCollection[]>([]);
  private readonly tagRows = signal<LibraryTag[]>([]);
  private readonly summaryValue = signal<LibrarySummary>(EMPTY_SUMMARY);
  private readonly taxonomyDone = signal(false);
  private readonly taxonomyBusy = signal(false);
  private readonly taxonomyFailure = signal<LibraryError | null>(null);
  private readonly ready = this.hasWorkspace.bind(this);
  private appliedPath: string | null | undefined = undefined;
  private epoch = 0;

  readonly collections = this.collectionRows.asReadonly();
  readonly tags = this.tagRows.asReadonly();
  readonly summary = this.summaryValue.asReadonly();
  readonly taxonomyLoaded = this.taxonomyDone.asReadonly();
  readonly taxonomyLoading = this.taxonomyBusy.asReadonly();
  readonly taxonomyError = this.taxonomyFailure.asReadonly();

  readonly images = new LibraryAssetCache<LibraryImage>(
    this.store.listImages.bind(this.store),
    this.ready,
  );
  readonly sounds = new LibraryAssetCache<LibrarySound>(
    this.store.listSounds.bind(this.store),
    this.ready,
  );
  readonly videos = new LibraryAssetCache<LibraryVideo>(
    this.store.listVideos.bind(this.store),
    this.ready,
  );
  readonly prompts = new LibraryAssetCache<LibraryPrompt>(
    this.store.listPrompts.bind(this.store),
    this.ready,
  );
  readonly voices = new LibraryAssetCache<LibraryVoice>(this.listVoices.bind(this), this.ready);
  readonly pronunciations = new LibraryAssetCache<LibraryPronunciation>(
    this.listPronunciations.bind(this),
    this.ready,
  );
  readonly imageThumbs = new LibraryMediaCache<string>(this.store.imageThumb.bind(this.store));
  readonly videoPosters = new LibraryMediaCache<string | null>(
    this.store.videoPoster.bind(this.store),
  );

  constructor() {
    watchWorkspacePath(this.workspace.current, this.applyWorkspace.bind(this));
  }

  async ensureTaxonomy(): Promise<void> {
    if (!this.taxonomyDone() && !this.taxonomyBusy()) {
      await this.loadTaxonomy();
    }
  }

  async loadTaxonomy(): Promise<void> {
    const epoch = this.epoch;
    this.taxonomyBusy.set(true);
    this.taxonomyFailure.set(null);
    try {
      const taxonomy = await this.store.taxonomy();
      if (epoch === this.epoch) {
        this.collectionRows.set(taxonomy.collections);
        this.tagRows.set(taxonomy.tags);
        this.summaryValue.set(taxonomy.summary);
        this.taxonomyDone.set(true);
      }
    } catch (cause) {
      if (epoch === this.epoch) {
        this.taxonomyFailure.set(toLibraryError(cause));
      }
    } finally {
      if (epoch === this.epoch) {
        this.taxonomyBusy.set(false);
      }
    }
  }

  async refreshSummary(): Promise<void> {
    this.summaryValue.set(await this.store.summary());
  }

  async refreshTags(): Promise<void> {
    this.tagRows.set(await this.store.tagList());
    await this.refreshSummary();
  }

  addCollection(collection: LibraryCollection): void {
    this.collectionRows.set([...this.collectionRows(), collection]);
  }

  replaceCollection(collection: LibraryCollection): void {
    this.collectionRows.set(replaceById(this.collectionRows(), collection));
  }

  removeCollection(id: number): void {
    this.collectionRows.set(withoutCollection(this.collectionRows(), id));
  }

  invalidateAssets(): void {
    for (const cache of this.assetCaches()) {
      cache.reloadIfLoaded();
    }
  }

  private listPronunciations(): Promise<LibraryPronunciation[]> {
    return this.store.listPronunciations().catch(noPronunciations);
  }

  private listVoices(): Promise<LibraryVoice[]> {
    return this.store.listVoices().catch(noVoices);
  }

  private hasWorkspace(): boolean {
    return (untracked(this.workspace.current)?.path ?? null) !== null;
  }

  private applyWorkspace(path: string | null): void {
    if (this.appliedPath !== undefined) {
      this.resetAll();
    }
    this.appliedPath = path;
    if (path === null) {
      return;
    }
    void this.ensureTaxonomy();
    for (const cache of this.assetCaches()) {
      cache.resume();
    }
  }

  private resetAll(): void {
    this.resetTaxonomy();
    this.imageThumbs.reset();
    this.videoPosters.reset();
    for (const cache of this.assetCaches()) {
      cache.reset();
    }
  }

  private resetTaxonomy(): void {
    this.epoch += 1;
    this.collectionRows.set([]);
    this.tagRows.set([]);
    this.summaryValue.set(EMPTY_SUMMARY);
    this.taxonomyDone.set(false);
    this.taxonomyBusy.set(false);
    this.taxonomyFailure.set(null);
  }

  private assetCaches(): LibraryAssetCache<{ id: number }>[] {
    return [this.images, this.sounds, this.videos, this.prompts, this.voices, this.pronunciations];
  }
}
