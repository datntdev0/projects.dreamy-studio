import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DialogHost } from '@shared/dialogs/dialog-host.component';
import { describe, expect, it } from 'vitest';

import { commit, eventually, find, flush, pick, press, text, type } from '../../../testing/dom';
import { createLibraryWorld, enterLibrary, LibraryWorld } from '../../../testing/library-fixtures';
import { LibraryService } from '../library.service';
import { LibraryManagementPanel } from './container.panel';
import { LibraryManagementTagPanel } from './tag.panel';

interface Screen {
  confirm: ComponentFixture<DialogHost>;
  list: ComponentFixture<LibraryManagementPanel>;
  panel: ComponentFixture<LibraryManagementTagPanel>;
}

const TAG_ROW_PREFIX = 'library-tag-row-';

async function mount(tag: string): Promise<Screen> {
  const panel = TestBed.createComponent(LibraryManagementTagPanel);
  panel.componentRef.setInput('tag', tag);
  const list = TestBed.createComponent(LibraryManagementPanel);
  const confirm = TestBed.createComponent(DialogHost);
  await enterLibrary([panel, list, confirm]);
  return { confirm, list, panel };
}

async function followSelection(screen: Screen): Promise<void> {
  const selection = TestBed.inject(LibraryService).taxonomySelection();
  screen.panel.componentRef.setInput('tag', selection ? String(selection.id) : '');
  await flush(screen.panel);
  await flush(screen.list);
}

function listedTags(screen: Screen): string[] {
  const root = screen.list.nativeElement as HTMLElement;
  const rows = root.querySelectorAll<HTMLElement>(`[data-testid^="${TAG_ROW_PREFIX}"]`);
  return Array.from(rows, rowTag);
}

function rowTag(row: HTMLElement): string {
  return row.dataset['testid']?.slice(TAG_ROW_PREFIX.length) ?? '';
}

function listedTotal(screen: Screen, tag: string): string {
  const row = find(screen.list, `${TAG_ROW_PREFIX}${tag}`);
  return row?.querySelector('td.num')?.textContent?.trim() ?? '';
}

async function confirmAction(world: LibraryWorld, screen: Screen): Promise<void> {
  await press(screen.confirm, 'dialog-host-accept');
  await eventually(screen.confirm, () =>
    expect(find(screen.confirm, 'dialog-host-panel')).toBeNull(),
  );
  await followSelection(screen);
  expect(world.ipc.called('library_tag_list')).toBeGreaterThan(1);
}

describe('LibraryManagementTagPanel', () => {
  it('renames the tag after normalizing the typed name', async () => {
    const world = createLibraryWorld();
    const screen = await mount('forest');

    await type(screen.panel, 'library-tag-panel-name', ' Dark Forest ');
    await commit(screen.panel, 'library-tag-panel-name');
    await eventually(screen.panel, () =>
      expect(TestBed.inject(LibraryService).taxonomySelection()?.id).toBe('dark-forest'),
    );
    await followSelection(screen);

    expect(world.ipc.lastArgs('library_tag_rename')).toEqual({ from: 'forest', to: 'dark-forest' });
    expect((find(screen.panel, 'library-tag-panel-name') as HTMLInputElement).value).toBe(
      'dark-forest',
    );
    expect(listedTags(screen)).toContain('dark-forest');
    expect(listedTags(screen)).not.toContain('forest');
  });

  it('turns a rename onto an existing tag into a merge after confirmation', async () => {
    const world = createLibraryWorld();
    const screen = await mount('forest');

    await type(screen.panel, 'library-tag-panel-name', 'night');
    await commit(screen.panel, 'library-tag-panel-name');

    expect(text(screen.confirm, 'dialog-host-message')).toBe(
      world.language.translate('library.tag.mergeQuestion', { tag: 'forest', target: 'night' }),
    );
    expect(world.ipc.called('library_tag_rename')).toBe(0);

    await confirmAction(world, screen);

    expect(world.ipc.lastArgs('library_tag_merge')).toEqual({ from: 'forest', into: 'night' });
    expect(listedTags(screen)).not.toContain('forest');
    expect(listedTotal(screen, 'night')).toBe('6');
  });

  it('merges the tag into the one picked from the list', async () => {
    const world = createLibraryWorld();
    const screen = await mount('hero');

    await pick(screen.panel, 'library-tag-panel-merge', 'forest');
    await confirmAction(world, screen);

    expect(world.ipc.lastArgs('library_tag_merge')).toEqual({ from: 'hero', into: 'forest' });
    expect(listedTags(screen)).toEqual(['forest', 'night']);
  });

  it('shows why the merge failed and keeps the confirmation open', async () => {
    const world = createLibraryWorld();
    world.ipc.fail('library_tag_merge', { code: 'tag_exists', detail: 'night' });
    const screen = await mount('forest');

    await pick(screen.panel, 'library-tag-panel-merge', 'night');
    await press(screen.confirm, 'dialog-host-accept');

    expect(text(screen.confirm, 'dialog-host-error')).toBe(
      world.language.translate('library.error.tagExists'),
    );
    expect(find(screen.confirm, 'dialog-host-panel')).not.toBeNull();
    expect(listedTags(screen)).toContain('forest');
  });

  it('deletes the tag after confirmation and leaves the resources', async () => {
    const world = createLibraryWorld();
    const screen = await mount('forest');

    await press(screen.panel, 'library-tag-panel-delete');
    expect(text(screen.confirm, 'dialog-host-warning')).toBe(
      world.language.translate('library.tag.deleteWarning', {
        count: 4,
        tag: 'forest',
        target: '',
      }),
    );
    await confirmAction(world, screen);

    expect(world.ipc.lastArgs('library_tag_delete')).toEqual({ tag: 'forest' });
    expect(listedTags(screen)).toEqual(['night', 'hero']);
    expect(find(screen.panel, 'library-tag-panel-missing')).not.toBeNull();
  });

  it('narrows the visible tags with the search field', async () => {
    createLibraryWorld();
    const screen = await mount('forest');
    expect(listedTags(screen)).toEqual(['forest', 'night', 'hero']);

    await type(screen.list, 'library-tag-search', ' NI ');
    expect(listedTags(screen)).toEqual(['night']);

    await type(screen.list, 'library-tag-search', 'zzz');
    expect(listedTags(screen)).toEqual([]);
    expect(find(screen.list, 'library-tags-pane')).not.toBeNull();
  });
});
