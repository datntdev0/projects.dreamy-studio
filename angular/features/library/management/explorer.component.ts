import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Icon } from '@components/icon';
import { collectionTabId } from '@layout/layout.models';
import { TabsService } from '@layout/tabs.service';
import { LibraryKind, LibraryTag } from '@services/models/library.models';
import { CoreModule } from '@shared/core.module';
import { fieldValue } from '@shared/utils/dom';

import { LibraryCollectionService } from '../library.collection.service';
import { sumCounts, tagsForKind } from '../library.rules';
import { LibraryService } from '../library.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-management-explorer',
  imports: [Icon, CoreModule],
  templateUrl: './explorer.component.html',
  host: { 'data-testid': 'library-management-explorer' },
})
export class LibraryManagementExplorer {
  readonly library = inject(LibraryService);
  readonly tabs = inject(TabsService);
  private readonly collectionAssets = inject(LibraryCollectionService);
  readonly open = signal(true);
  readonly filtersOpen = signal(true);
  toggle(): void {
    this.open.set(!this.open());
  }
  toggleFilters(): void {
    this.filtersOpen.set(!this.filtersOpen());
  }
  isActive(id: number): boolean {
    return this.tabs.activeId() === collectionTabId(id);
  }
  isImagesActive(): boolean {
    return this.tabs.isActive('images');
  }
  isSoundsActive(): boolean {
    return this.tabs.isActive('sounds');
  }
  isVideosActive(): boolean {
    return this.tabs.isActive('videos');
  }
  isPromptsActive(): boolean {
    return this.tabs.isActive('prompts');
  }
  isVoicesActive(): boolean {
    return this.tabs.isActive('voices');
  }
  activeKind(): LibraryKind | null {
    const active = this.tabs.activeId();
    if (active === 'images') return 'image';
    if (active === 'sounds') return 'sound';
    if (active === 'videos') return 'video';
    if (active === 'prompts') return 'prompt';
    if (active === 'voices') return 'voice';
    return null;
  }
  activeCollectionId(): number | null {
    const tab = this.tabs.active();
    return tab.kind === 'collection' ? tab.collectionId : null;
  }
  filterTags(): LibraryTag[] {
    const collection = this.activeCollectionId();
    if (collection !== null) return this.collectionAssets.tags(collection);
    const kind = this.activeKind();
    return kind ? tagsForKind(this.library.tags(), kind) : this.library.tags();
  }
  tagCount(tag: LibraryTag): number {
    const kind = this.activeKind();
    return kind ? tag.counts[kind] : this.count(tag.counts);
  }
  assetCount(kind: LibraryKind): number {
    return this.library.summary().assets[kind];
  }
  isTagOn(tag: string): boolean {
    return this.library.filterTags().includes(tag);
  }
  openCollections(): void {
    this.tabs.openCollections();
  }
  openImages(): void {
    this.tabs.openImages();
  }
  openSounds(): void {
    this.tabs.openSounds();
  }
  openVideos(): void {
    this.tabs.openVideos();
  }
  openPrompts(): void {
    this.tabs.openPrompts();
  }
  openVoices(): void {
    this.tabs.openVoices();
  }
  openCollection(id: number, name: string): void {
    this.library.selectCollection(id);
    this.tabs.openCollection(id, name);
  }
  setCollectionFilter(event: Event): void {
    const value = fieldValue(event);
    this.library.setFilterCollection(
      value === '' ? null : value === 'none' ? 'none' : Number(value),
    );
  }
  count(counts: Parameters<typeof sumCounts>[0]): number {
    return sumCounts(counts);
  }
}
