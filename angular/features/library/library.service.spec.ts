import { TestBed } from '@angular/core/testing';
import { TabsService } from '@layout/tabs.service';
import { LibraryKind } from '@services/models/library.models';
import { WorkspaceContextService } from '@services/workspace-context.service';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HERO_COLLECTION_ID, VILLAIN_COLLECTION_ID } from '../../testing/library-fixtures';
import { createLibraryWorld, LibraryWorld, tagRow } from '../../testing/library-fixtures';
import { enterWorkspace } from '../../testing/novel-fixtures';
import { LibraryService } from './library.service';

const VIEW_STORAGE_KEY = 'ds.lb.view';

const OTHER_WORKSPACE = { result: 'entered', name: 'other', path: 'C:/workspaces/other' };

const TAB_OF_KIND: [LibraryKind, string][] = [
  ['image', 'images'],
  ['sound', 'sounds'],
  ['video', 'videos'],
  ['prompt', 'prompts'],
  ['voice', 'voices'],
];

function rowName(row: { tag: string }): string {
  return row.tag;
}

async function startLibrary(): Promise<{ library: LibraryService; world: LibraryWorld }> {
  const world = createLibraryWorld();
  const library = TestBed.inject(LibraryService);
  await enterWorkspace();
  TestBed.tick();
  await vi.waitFor(() => expectLoaded(library));
  return { library, world };
}

function expectLoaded(library: LibraryService): void {
  TestBed.tick();
  expect(library.loaded()).toBe(true);
}

describe('LibraryService', () => {
  beforeEach(() => {
    localStorage.removeItem(VIEW_STORAGE_KEY);
  });

  afterEach(() => {
    localStorage.removeItem(VIEW_STORAGE_KEY);
  });

  it('drops the selection when its collection is deleted', async () => {
    const { library } = await startLibrary();
    library.select({ kind: 'col', id: HERO_COLLECTION_ID });
    expect(library.taxonomySelection()).toEqual({ kind: 'col', id: HERO_COLLECTION_ID });

    await library.deleteCollection(HERO_COLLECTION_ID);

    expect(library.taxonomySelection()).toBeNull();
  });

  it('drops the selection when its tag is deleted and follows a renamed tag', async () => {
    const { library } = await startLibrary();
    library.selectTag('forest');
    expect(library.taxonomySelection()).toEqual({ kind: 'tag', id: 'forest' });

    await library.renameTag('forest', 'woods');
    expect(library.taxonomySelection()).toEqual({ kind: 'tag', id: 'woods' });

    await library.deleteTag('woods');
    expect(library.taxonomySelection()).toBeNull();
  });

  it('drops filters that point at deleted tags and collections', async () => {
    const { library } = await startLibrary();
    library.toggleFilterTag('forest');
    library.toggleFilterTag('night');
    library.setFilterCollection(VILLAIN_COLLECTION_ID);
    expect(library.filterTags()).toEqual(['forest', 'night']);
    expect(library.filtersActive()).toBe(true);

    await library.deleteTag('forest');
    await library.deleteCollection(VILLAIN_COLLECTION_ID);

    expect(library.filterTags()).toEqual(['night']);
    expect(library.filterCollection()).toBeNull();
    expect(library.filtersActive()).toBe(true);
  });

  it('keeps the uncategorized collection filter when a collection is deleted', async () => {
    const { library } = await startLibrary();
    library.setFilterCollection('none');

    await library.deleteCollection(HERO_COLLECTION_ID);

    expect(library.filterCollection()).toBe('none');
  });

  it('keeps a filter tag hidden until the taxonomy knows it and drops it when it disappears', async () => {
    const { library, world } = await startLibrary();
    library.toggleFilterTag('forest');
    world.library.tags.push(tagRow('ghost'));
    library.toggleFilterTag('ghost');
    expect(library.filterTags()).toEqual(['forest']);

    await library.refreshTaxonomy();

    expect(library.filterTags()).toEqual(['forest', 'ghost']);
    world.library.tags.pop();
    await library.refreshTaxonomy();
    expect(library.filterTags()).toEqual(['forest']);
  });

  it('resets selection, search and filters when the workspace changes', async () => {
    const { library, world } = await startLibrary();
    library.select({ kind: 'col', id: HERO_COLLECTION_ID });
    library.setTaxonomyQuery('for');
    library.toggleFilterTag('night');
    library.setFilterCollection(HERO_COLLECTION_ID);
    expect(library.visibleTags().map(rowName)).toEqual(['forest']);
    world.ipc.reply('workspace_enter', OTHER_WORKSPACE);

    await TestBed.inject(WorkspaceContextService).enter();
    TestBed.tick();

    expect(library.taxonomySelection()).toBeNull();
    expect(library.taxonomyQuery()).toBe('');
    expect(library.filterTags()).toEqual([]);
    expect(library.filterCollection()).toBeNull();
    expect(library.filtersActive()).toBe(false);
  });

  it.each(TAB_OF_KIND)('opens the %s tab filtered by the viewed tag', async (kind, tab) => {
    const { library } = await startLibrary();

    library.viewTag(kind, 'night');

    expect(TestBed.inject(TabsService).activeId()).toBe(tab);
    expect(library.filterTags()).toEqual(['night']);
  });

  it('keeps the chosen view mode in local storage across sessions', async () => {
    const { library } = await startLibrary();
    expect(library.viewMode()).toBe('grid');

    library.setViewMode('list');

    expect(localStorage.getItem(VIEW_STORAGE_KEY)).toBe('list');
    TestBed.resetTestingModule();
    createLibraryWorld();
    expect(TestBed.inject(LibraryService).viewMode()).toBe('list');
  });
});
