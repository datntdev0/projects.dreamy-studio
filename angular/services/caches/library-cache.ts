import { signal } from '@angular/core';
import { Identified, replaceById, withoutIds, withoutKeys } from '@shared/utils/collection';

import { LibraryError, toLibraryError } from '../models/library.models';

export type LibraryReady = () => boolean;

export class LibraryAssetCache<T extends Identified> {
  private readonly rows = signal<T[]>([]);
  private readonly done = signal(false);
  private readonly busy = signal(false);
  private readonly failure = signal<LibraryError | null>(null);
  private pending: Promise<void> | null = null;
  private active = false;
  private epoch = 0;

  readonly items = this.rows.asReadonly();
  readonly loaded = this.done.asReadonly();
  readonly loading = this.busy.asReadonly();
  readonly error = this.failure.asReadonly();

  constructor(
    private readonly fetch: () => Promise<T[]>,
    private readonly ready: LibraryReady,
  ) {}

  ensureLoaded(): Promise<void> {
    this.active = true;
    if (this.done()) {
      return Promise.resolve();
    }
    if (this.pending) {
      return this.pending;
    }
    return this.ready() ? this.load() : Promise.resolve();
  }

  load(): Promise<void> {
    this.active = true;
    this.pending = this.fetchRows(this.epoch);
    return this.pending;
  }

  find(id: number): T | undefined {
    return this.rows().find(hasId.bind(null, id));
  }

  prepend(item: T): void {
    this.rows.set([item, ...this.rows()]);
  }

  replace(item: T): void {
    this.rows.set(replaceById(this.rows(), item));
  }

  removeIds(ids: Set<number>): void {
    this.rows.set(withoutIds(this.rows(), ids));
  }

  resume(): void {
    if (this.active) {
      void this.ensureLoaded();
    }
  }

  reloadIfLoaded(): void {
    if (this.done()) {
      void this.load();
    }
  }

  reset(): void {
    this.epoch += 1;
    this.pending = null;
    this.rows.set([]);
    this.done.set(false);
    this.busy.set(false);
    this.failure.set(null);
  }

  private async fetchRows(epoch: number): Promise<void> {
    this.busy.set(true);
    this.failure.set(null);
    try {
      const rows = await this.fetch();
      if (epoch === this.epoch) {
        this.rows.set(rows);
        this.done.set(true);
      }
    } catch (cause) {
      if (epoch === this.epoch) {
        this.failure.set(toLibraryError(cause));
      }
    } finally {
      if (epoch === this.epoch) {
        this.busy.set(false);
        this.pending = null;
      }
    }
  }
}

export class LibraryMediaCache<V> {
  private readonly entries = signal<Record<number, V>>({});
  private readonly pending = new Set<number>();
  private epoch = 0;

  constructor(private readonly fetch: (id: number) => Promise<V>) {}

  get(id: number): V | null {
    const entries = this.entries();
    if (id in entries) {
      return entries[id] as V;
    }
    if (!this.pending.has(id)) {
      this.pending.add(id);
      void this.fetchEntry(id);
    }
    return null;
  }

  peek(id: number): V | null {
    return this.entries()[id] ?? null;
  }

  drop(ids: Set<number>): void {
    this.entries.set(withoutKeys(this.entries(), ids));
  }

  reset(): void {
    this.epoch += 1;
    this.entries.set({});
    this.pending.clear();
  }

  private async fetchEntry(id: number): Promise<void> {
    const epoch = this.epoch;
    try {
      const value = await this.fetch(id);
      if (epoch === this.epoch) {
        this.entries.set({ ...this.entries(), [id]: value });
      }
    } catch {
      return;
    } finally {
      this.pending.delete(id);
    }
  }
}

function hasId(id: number, item: Identified): boolean {
  return item.id === id;
}
