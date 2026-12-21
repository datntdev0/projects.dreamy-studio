import { afterRenderEffect, computed, Directive, ElementRef, inject, input } from '@angular/core';
import { linkedSignal, OnDestroy, Signal, untracked, WritableSignal } from '@angular/core';

export interface LazyWindow {
  readonly hasMore: Signal<boolean>;
  readonly items: Signal<unknown[]>;
  more(): void;
}

export interface LazyListOptions<T> {
  key?: () => unknown;
  pinned?: (item: T) => boolean;
}

interface LazyAnchor {
  key: unknown;
  pinned: number;
}

interface LazyPrevious {
  source: LazyAnchor;
  value: number;
}

export const LAZY_PAGE_SIZE = 250;

const LAZY_ROOT_MARGIN = '320px';

function isIntersecting(entry: IntersectionObserverEntry): boolean {
  return entry.isIntersecting;
}

function pageCeil(count: number): number {
  return Math.ceil(count / LAZY_PAGE_SIZE) * LAZY_PAGE_SIZE;
}

function scrollParentOf(element: HTMLElement): HTMLElement | null {
  let current = element.parentElement;
  while (current) {
    const overflow = getComputedStyle(current).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') {
      return current;
    }
    current = current.parentElement;
  }
  return null;
}

export class LazyList<T> implements LazyWindow {
  readonly hasMore = computed(this.buildHasMore.bind(this));
  readonly items = computed(this.buildItems.bind(this));
  private readonly limit: WritableSignal<number>;
  private readonly options: LazyListOptions<T>;
  private readonly source: () => T[];

  constructor(source: () => T[], options: LazyListOptions<T> = {}) {
    this.source = source;
    this.options = options;
    this.limit = linkedSignal({
      source: this.buildAnchor.bind(this),
      computation: this.fitLimit.bind(this),
    });
  }

  more(): void {
    if (this.hasMore()) {
      this.limit.update(this.nextLimit.bind(this));
    }
  }

  private buildAnchor(): LazyAnchor {
    const pinned = this.options.pinned;
    return { key: this.options.key?.(), pinned: pinned ? this.source().findIndex(pinned) : -1 };
  }

  private buildHasMore(): boolean {
    return this.source().length > this.limit();
  }

  private buildItems(): T[] {
    const all = this.source();
    const limit = this.limit();
    return all.length > limit ? all.slice(0, limit) : all;
  }

  private fitLimit(anchor: LazyAnchor, previous?: LazyPrevious): number {
    const kept = previous && Object.is(previous.source.key, anchor.key);
    const base = kept ? previous.value : LAZY_PAGE_SIZE;
    return Math.max(base, pageCeil(anchor.pinned + 1));
  }

  private nextLimit(limit: number): number {
    return limit + LAZY_PAGE_SIZE;
  }
}

@Directive({
  selector: '[dsLazySentinel]',
  host: { class: 'lazy-sentinel', 'aria-hidden': 'true', 'data-testid': 'lazy-sentinel' },
})
export class LazySentinel implements OnDestroy {
  readonly list = input.required<LazyWindow>({ alias: 'dsLazySentinel' });

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private observer: IntersectionObserver | null = null;

  constructor() {
    afterRenderEffect(this.syncObserver.bind(this));
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
  }

  private observe(): void {
    const element = this.host.nativeElement;
    this.observer?.disconnect();
    this.observer = new IntersectionObserver(this.onIntersect.bind(this), {
      root: scrollParentOf(element),
      rootMargin: LAZY_ROOT_MARGIN,
    });
    this.observer.observe(element);
  }

  private onIntersect(entries: IntersectionObserverEntry[]): void {
    if (entries.some(isIntersecting)) {
      this.list().more();
    }
  }

  private syncObserver(): void {
    this.list().items();
    untracked(this.observe.bind(this));
  }
}
