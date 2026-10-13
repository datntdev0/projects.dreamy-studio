import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DialogHost } from '@shared/dialogs/dialog-host.component';
import { describe, expect, it } from 'vitest';

import { commit, eventually, find, flush, press, text, type } from '../../../testing/dom';
import { enterLibrary, HERO_COLLECTION_ID, optionLabel } from '../../../testing/library-fixtures';
import { createLibraryWorld, LibraryWorld } from '../../../testing/library-fixtures';
import { LibraryCollectionDialog } from '../_dialogs/collection.dialog';
import { LibraryDialogsService } from '../library.dialogs.service';
import { LibraryManagementCollectionPanel } from './collection.panel';
import { LibraryManagementExplorer } from './explorer.component';

interface Screen {
  confirm: ComponentFixture<DialogHost>;
  create: ComponentFixture<LibraryCollectionDialog>;
  explorer: ComponentFixture<LibraryManagementExplorer>;
  panel: ComponentFixture<LibraryManagementCollectionPanel>;
}

const UNFILED_FILTER = 'library-explorer-filter-collection-select';

const NEW_COLLECTION_ID = 100;

async function mount(): Promise<Screen> {
  const panel = TestBed.createComponent(LibraryManagementCollectionPanel);
  panel.componentRef.setInput('collectionId', HERO_COLLECTION_ID);
  const confirm = TestBed.createComponent(DialogHost);
  const create = TestBed.createComponent(LibraryCollectionDialog);
  const explorer = TestBed.createComponent(LibraryManagementExplorer);
  await enterLibrary([panel, confirm, create, explorer]);
  return { confirm, create, explorer, panel };
}

async function openCreateDialog(screen: Screen): Promise<void> {
  TestBed.inject(LibraryDialogsService).openCreateCollection();
  await flush(screen.create);
}

function unfiledLabel(world: LibraryWorld, screen: Screen): string {
  const name = world.language.translate('library.unfiled');
  return optionLabel(screen.explorer, UNFILED_FILTER, 'none').replace(name, '').trim();
}

describe('LibraryManagementCollectionPanel', () => {
  it('creates a collection from the create dialog', async () => {
    const world = createLibraryWorld();
    const screen = await mount();
    await openCreateDialog(screen);

    await type(screen.create, 'library-collection-dialog-name', 'Backdrops');
    await type(screen.create, 'library-collection-dialog-description', ' wide shots ');
    await press(screen.create, 'library-collection-dialog-submit');

    await eventually(screen.create, () =>
      expect(find(screen.create, 'library-collection-dialog-panel')).toBeNull(),
    );
    expect(world.ipc.lastArgs('library_collection_create')).toEqual({
      input: { name: 'Backdrops', description: 'wide shots' },
    });
    const row = `library-explorer-collection-${NEW_COLLECTION_ID}`;
    await eventually(screen.explorer, () => expect(find(screen.explorer, row)).not.toBeNull());
    expect(text(screen.explorer, row)).toContain('Backdrops');
  });

  it('refuses a collection name that already exists', async () => {
    const world = createLibraryWorld();
    const screen = await mount();
    await openCreateDialog(screen);

    await type(screen.create, 'library-collection-dialog-name', 'hero ART');
    await press(screen.create, 'library-collection-dialog-submit');

    expect(text(screen.create, 'library-collection-dialog-error')).toBe(
      world.language.translate('library.error.collectionExists'),
    );
    expect(find(screen.create, 'library-collection-dialog-panel')).not.toBeNull();
    expect(world.ipc.called('library_collection_create')).toBe(0);
  });

  it('edits the name and the description of the collection', async () => {
    const world = createLibraryWorld();
    const screen = await mount();

    await type(screen.panel, 'library-collection-panel-name', '  Heroes ');
    await commit(screen.panel, 'library-collection-panel-name');
    await type(screen.panel, 'library-collection-panel-description', 'Concept art');
    await commit(screen.panel, 'library-collection-panel-description');

    expect(world.ipc.argsOf('library_collection_update')).toEqual([
      { id: HERO_COLLECTION_ID, patch: { name: 'Heroes' } },
      { id: HERO_COLLECTION_ID, patch: { description: 'Concept art' } },
    ]);
    const row = `library-explorer-collection-${HERO_COLLECTION_ID}`;
    await eventually(screen.explorer, () => expect(text(screen.explorer, row)).toContain('Heroes'));
  });

  it('keeps the name and shows an error when renaming onto another collection', async () => {
    const world = createLibraryWorld();
    const screen = await mount();

    await type(screen.panel, 'library-collection-panel-name', 'villains');
    await commit(screen.panel, 'library-collection-panel-name');

    expect(text(screen.panel, 'library-collection-panel-error')).toBe(
      world.language.translate('library.error.collectionExists'),
    );
    const field = find(screen.panel, 'library-collection-panel-name') as HTMLInputElement;
    expect(field.value).toBe('Hero Art');
    expect(world.ipc.called('library_collection_update')).toBe(0);
  });

  it('asks before deleting and moves the assets to uncategorized', async () => {
    const world = createLibraryWorld();
    const screen = await mount();
    const before = unfiledLabel(world, screen);

    await press(screen.panel, 'library-collection-panel-delete');
    expect(text(screen.confirm, 'dialog-host-warning')).toBe(
      world.language.translate('library.delete.warning', { count: 4 }),
    );
    await press(screen.confirm, 'dialog-host-cancel');
    expect(world.ipc.called('library_collection_delete')).toBe(0);
    expect(find(screen.panel, 'library-collection-panel-content')).not.toBeNull();

    await press(screen.panel, 'library-collection-panel-delete');
    await press(screen.confirm, 'dialog-host-accept');

    await eventually(screen.panel, () =>
      expect(find(screen.panel, 'library-collection-panel-missing')).not.toBeNull(),
    );
    expect(world.ipc.lastArgs('library_collection_delete')).toEqual({ id: HERO_COLLECTION_ID });
    await eventually(screen.explorer, () => expect(unfiledLabel(world, screen)).not.toBe(before));
    expect(before).toBe('(3)');
    expect(unfiledLabel(world, screen)).toBe('(7)');
    expect(find(screen.explorer, `library-explorer-collection-${HERO_COLLECTION_ID}`)).toBeNull();
  });
});
