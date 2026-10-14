import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LookbookEntry } from '@services/models/lookbook.models';
import { describe, expect, it } from 'vitest';

import { commit, eventually, find, flush, isDisabled, pick, press } from '../../../../testing/dom';
import { text, type } from '../../../../testing/dom';
import {
  baseVariant,
  createLookbookWorld,
  LOOKBOOK_PROJECT_ID,
} from '../../../../testing/lookbook-fixtures';
import { lookbookBook, lookbookEntry, lookbookGroup } from '../../../../testing/lookbook-fixtures';
import { lookbookVariant, lookbookVersion } from '../../../../testing/lookbook-fixtures';
import { LookbookWorld } from '../../../../testing/lookbook-fixtures';
import { enterWorkspace } from '../../../../testing/novel-fixtures';
import { LookbookService } from '../lookbook.service';
import { LookbookBoardPanel } from './container.panel';
import { LookbookBoardInspectorPanel } from './inspector.panel';

interface Screen {
  board: ComponentFixture<LookbookBoardPanel>;
  panel: ComponentFixture<LookbookBoardInspectorPanel>;
}

function ranger(partial: Partial<LookbookEntry> = {}): LookbookEntry {
  return lookbookEntry('e-1', 'character', 'Lin', {
    description: 'A tall ranger',
    variants: [baseVariant('v-1')],
    ...partial,
  });
}

function threeVersions(): LookbookEntry {
  return ranger({
    variants: [
      baseVariant('v-1', {
        versions: [lookbookVersion(1), lookbookVersion(2), lookbookVersion(3)],
      }),
    ],
  });
}

function withOutfit(): LookbookEntry {
  return ranger({
    variants: [baseVariant('v-1'), lookbookVariant('v-2', 'Winter coat', { description: 'Fur' })],
  });
}

async function mount(): Promise<Screen> {
  await enterWorkspace();
  const board = TestBed.createComponent(LookbookBoardPanel);
  board.componentRef.setInput('projectId', LOOKBOOK_PROJECT_ID);
  const panel = TestBed.createComponent(LookbookBoardInspectorPanel);
  panel.componentRef.setInput('projectId', LOOKBOOK_PROJECT_ID);
  await TestBed.inject(LookbookService).ensureLoaded(LOOKBOOK_PROJECT_ID);
  await flush(board);
  await flush(panel);
  await eventually(board, () => expect(find(board, 'lb-root')).not.toBeNull());
  return { board, panel };
}

function activeNo(world: LookbookWorld): number | null | undefined {
  return world.lookbook.variant('e-1', 'v-1')?.active;
}

describe('LookbookBoardInspectorPanel', () => {
  it('shows nothing while the lookbook has no entry', async () => {
    createLookbookWorld();
    const { panel } = await mount();

    expect(find(panel, 'lookbook-ins-entry')).toBeNull();
    expect(find(panel, 'lookbook-ins-variant')).toBeNull();
  });

  it('shows the fields of the selected entry', async () => {
    const world = createLookbookWorld({ book: lookbookBook([ranger()]) });
    const { panel } = await mount();

    expect((find(panel, 'lookbook-ins-name') as HTMLInputElement).value).toBe('Lin');
    expect((find(panel, 'lookbook-ins-description') as HTMLTextAreaElement).value).toBe(
      'A tall ranger',
    );
    expect(text(panel, 'lookbook-ins-kind')).toBe(
      world.language.translate('lookbook.kind.character'),
    );
  });

  it('renames the entry and shows the new name on the board', async () => {
    const world = createLookbookWorld({ book: lookbookBook([ranger()]) });
    const screen = await mount();

    await type(screen.panel, 'lookbook-ins-name', '  Lin Mo ');
    await commit(screen.panel, 'lookbook-ins-name');

    await eventually(screen.board, () =>
      expect(text(screen.board, 'lb-entry-name')).toBe('Lin Mo'),
    );
    await eventually(screen.panel, () => expect(world.lookbook.entry('e-1')?.name).toBe('Lin Mo'));
  });

  it('ignores a blank name', async () => {
    const world = createLookbookWorld({ book: lookbookBook([ranger()]) });
    const screen = await mount();

    await type(screen.panel, 'lookbook-ins-name', '   ');
    await commit(screen.panel, 'lookbook-ins-name');

    expect(text(screen.board, 'lb-entry-name')).toBe('Lin');
    expect(world.ipc.called('lookbook_save')).toBe(0);
  });

  it('saves the appearance description', async () => {
    const world = createLookbookWorld({ book: lookbookBook([ranger()]) });
    const screen = await mount();

    await type(screen.panel, 'lookbook-ins-description', 'Scarred and silent');
    await commit(screen.panel, 'lookbook-ins-description');

    await eventually(screen.board, () =>
      expect(text(screen.board, 'lb-entry-description')).toBe('Scarred and silent'),
    );
    await eventually(screen.panel, () =>
      expect(world.lookbook.entry('e-1')?.description).toBe('Scarred and silent'),
    );
  });

  it('moves the entry into a group and back out', async () => {
    const world = createLookbookWorld({
      book: lookbookBook([ranger()], { groups: [lookbookGroup('g-1', 'character', 'Heroes')] }),
    });
    const screen = await mount();

    await pick(screen.panel, 'lookbook-ins-group', 'g-1');
    await eventually(screen.panel, () => expect(world.lookbook.entry('e-1')?.groupId).toBe('g-1'));
    expect(text(screen.board, 'lb-grp-g-1')).toContain('Heroes');

    await pick(screen.panel, 'lookbook-ins-group', '');

    await eventually(screen.panel, () => expect(world.lookbook.entry('e-1')?.groupId).toBeNull());
  });

  it('removes the entry from the lookbook', async () => {
    const world = createLookbookWorld({ book: lookbookBook([ranger()]) });
    const screen = await mount();

    await press(screen.panel, 'lookbook-ins-remove');

    expect(find(screen.panel, 'lookbook-ins-entry')).toBeNull();
    expect(find(screen.board, 'lb-empty')).not.toBeNull();
    await eventually(screen.panel, () => expect(world.lookbook.book?.entries).toHaveLength(0));
  });

  describe('variant', () => {
    it('has no description field for the base look', async () => {
      createLookbookWorld({ book: lookbookBook([ranger()]) });
      const { panel } = await mount();

      expect(find(panel, 'lookbook-ins-variant')).not.toBeNull();
      expect(find(panel, 'lookbook-ins-variant-description')).toBeNull();
      expect(find(panel, 'lookbook-ins-noimage')).not.toBeNull();
      expect(find(panel, 'lookbook-ins-version-index')).toBeNull();
    });

    it('edits the description of the outfit that is selected on the board', async () => {
      const world = createLookbookWorld({ book: lookbookBook([withOutfit()]) });
      const screen = await mount();

      find(screen.board, 'lb-card-v-2')?.click();
      await flush(screen.board);
      await flush(screen.panel);
      expect(
        (find(screen.panel, 'lookbook-ins-variant-description') as HTMLTextAreaElement).value,
      ).toBe('Fur');
      await type(screen.panel, 'lookbook-ins-variant-description', 'Fur and leather');
      await commit(screen.panel, 'lookbook-ins-variant-description');

      await eventually(screen.panel, () =>
        expect(world.lookbook.variant('e-1', 'v-2')?.description).toBe('Fur and leather'),
      );
      expect(world.lookbook.variant('e-1', 'v-1')?.description).toBe('');
    });

    it('steps through the versions and keeps the choice', async () => {
      const world = createLookbookWorld({ book: lookbookBook([threeVersions()]) });
      const screen = await mount();
      const index = (current: number) =>
        world.language.translate('lookbook.version.index', { index: current, count: 3 });
      expect(text(screen.panel, 'lookbook-ins-version-index')).toBe(index(3));
      expect(isDisabled(screen.panel, 'lookbook-ins-version-next')).toBe(true);

      await press(screen.panel, 'lookbook-ins-version-prev');

      expect(text(screen.panel, 'lookbook-ins-version-index')).toBe(index(2));
      expect(isDisabled(screen.panel, 'lookbook-ins-version-next')).toBe(false);
      await eventually(screen.panel, () => expect(activeNo(world)).toBe(2));

      await press(screen.panel, 'lookbook-ins-version-1');

      expect(text(screen.panel, 'lookbook-ins-version-index')).toBe(index(1));
      expect(isDisabled(screen.panel, 'lookbook-ins-version-prev')).toBe(true);
      await eventually(screen.panel, () => expect(activeNo(world)).toBe(1));
    });

    it('falls back to the latest version when the active one is deleted', async () => {
      const world = createLookbookWorld({ book: lookbookBook([threeVersions()]) });
      const screen = await mount();

      await press(screen.panel, 'lookbook-ins-version-delete-3');

      expect(find(screen.panel, 'lookbook-ins-version-3')).toBeNull();
      expect(text(screen.panel, 'lookbook-ins-version-index')).toBe(
        world.language.translate('lookbook.version.index', { index: 2, count: 2 }),
      );
      await eventually(screen.panel, () => expect(activeNo(world)).toBe(2));
    });

    it('keeps the active version when another one is deleted', async () => {
      const world = createLookbookWorld({ book: lookbookBook([threeVersions()]) });
      const screen = await mount();

      await press(screen.panel, 'lookbook-ins-version-delete-1');

      await eventually(screen.panel, () =>
        expect(world.lookbook.variant('e-1', 'v-1')?.versions.map((item) => item.no)).toEqual([
          2, 3,
        ]),
      );
      expect(activeNo(world)).toBe(3);
    });

    it('goes back to no image once every version is deleted', async () => {
      const world = createLookbookWorld({
        book: lookbookBook([
          ranger({ variants: [baseVariant('v-1', { versions: [lookbookVersion(1)] })] }),
        ]),
      });
      const screen = await mount();
      expect(text(screen.panel, 'lookbook-ins-version-index')).toBe(
        world.language.translate('lookbook.version.index', { index: 1, count: 1 }),
      );

      await press(screen.panel, 'lookbook-ins-version-delete-1');

      expect(find(screen.panel, 'lookbook-ins-noimage')).not.toBeNull();
      expect(find(screen.board, 'lb-empty-v-1')).not.toBeNull();
      await eventually(screen.panel, () => expect(activeNo(world)).toBeNull());
    });
  });
});
