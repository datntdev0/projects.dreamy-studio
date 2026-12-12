import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { collectionTabId } from '@layout/layout.models';
import { TabsService } from '@layout/tabs.service';
import { KindCounts, LibraryCollection } from '@services/models/library.models';
import { LibraryKind, LibraryTag } from '@services/models/library.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';

import { LibraryCollectionService } from '../library.collection.service';
import { LibraryPronunciationService } from '../library.pronunciations.service';
import { sumCounts, tagsForKind } from '../library.rules';
import { LibraryService } from '../library.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-management-explorer',
  imports: [Icon, Picker, CoreModule],
  templateUrl: './explorer.component.html',
  host: { 'data-testid': 'library-management-explorer', class: 'contents' },
})
export class LibraryManagementExplorer {
  readonly library = inject(LibraryService);
  readonly tabs = inject(TabsService);
  readonly pronunciations = inject(LibraryPronunciationService);
  private readonly collectionAssets = inject(LibraryCollectionService);
  private readonly languageService = inject(LanguageService);
  readonly open = signal(true);
  readonly filtersOpen = signal(true);
  readonly collectionFilterOptions = computed(this.buildCollectionFilterOptions.bind(this));
  readonly collectionFilterValue = computed(this.buildCollectionFilterValue.bind(this));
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
  isPronunciationsActive(): boolean {
    return this.tabs.isActive('pronunciations');
  }
  openPronunciations(): void {
    this.tabs.openPronunciations();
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
  setCollectionFilter(value: string): void {
    this.library.setFilterCollection(
      value === '' ? null : value === 'none' ? 'none' : Number(value),
    );
  }
  count(counts: KindCounts): number {
    return sumCounts(counts);
  }
  private buildCollectionFilterOptions(): PickerOption[] {
    const summary = this.library.summary();
    const all = this.filterLabel('library.explorer.filters.allCollections', summary.assets);
    const unfiled = this.filterLabel('library.unfiled', summary.unfiled);
    return [
      { value: '', label: all },
      { value: 'none', label: unfiled },
      ...this.library.collections().map(this.collectionFilterOption.bind(this)),
    ];
  }
  private buildCollectionFilterValue(): string {
    return String(this.library.filterCollection() ?? '');
  }
  private collectionFilterOption(collection: LibraryCollection): PickerOption {
    return {
      value: String(collection.id),
      label: this.countLabel(collection.name, collection.counts),
    };
  }
  private filterLabel(key: LanguageKey, counts: KindCounts): string {
    return this.countLabel(this.languageService.translate(key), counts);
  }
  private countLabel(name: string, counts: KindCounts): string {
    return `${name} (${this.count(counts)})`;
  }
}
