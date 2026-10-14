import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LookbookKind } from '@services/models/lookbook.models';
import { describe, expect, it } from 'vitest';

import { eventually, find, flush, isDisabled, press, text } from '../../../../testing/dom';
import {
  createLookbookWorld,
  LIN_LOOKS,
  LOOKBOOK_PROJECT_ID,
} from '../../../../testing/lookbook-fixtures';
import { lookbookBook, lookbookEntry, LookbookWorld } from '../../../../testing/lookbook-fixtures';
import { enterWorkspace } from '../../../../testing/novel-fixtures';
import { LookbookBoardPanel } from '../board/container.panel';
import { LookbookDialogsService } from '../lookbook.dialogs.service';
import { LookbookService } from '../lookbook.service';
import { LookbookImportDialog } from './import.dialog';

interface Screen {
  board: ComponentFixture<LookbookBoardPanel>;
  dialog: ComponentFixture<LookbookImportDialog>;
}

async function mount(): Promise<Screen> {
  await enterWorkspace();
  const board = TestBed.createComponent(LookbookBoardPanel);
  board.componentRef.setInput('projectId', LOOKBOOK_PROJECT_ID);
  const dialog = TestBed.createComponent(LookbookImportDialog);
  await TestBed.inject(LookbookService).ensureLoaded(LOOKBOOK_PROJECT_ID);
  await flush(board);
  await flush(dialog);
  await eventually(board, () => expect(find(board, 'lb-root')).not.toBeNull());
  return { board, dialog };
}

async function open(screen: Screen, kind: LookbookKind = 'character'): Promise<void> {
  TestBed.inject(LookbookDialogsService).openImport({ projectId: LOOKBOOK_PROJECT_ID, kind });
  await flush(screen.dialog);
}

function tick(dialog: ComponentFixture<LookbookImportDialog>, kbId: string): HTMLInputElement {
  return find(dialog, `lookbook-import-input-${kbId}`) as HTMLInputElement;
}

function label(world: LookbookWorld, count: number): string {
  return world.language.translate('lookbook.import.go', { n: count });
}

describe('LookbookImportDialog', () => {
  it('stays closed until an import is requested', async () => {
    createLookbookWorld();
    const { dialog } = await mount();

    expect(find(dialog, 'lookbook-import-modal')).toBeNull();
  });

  it('lists the subjects of the kind with every one ticked', async () => {
    const world = createLookbookWorld();
    const screen = await mount();

    await open(screen);

    expect(find(screen.dialog, 'lookbook-import-list')?.children).toHaveLength(2);
    expect(find(screen.dialog, 'lookbook-import-row-kb-city')).toBeNull();
    expect(find(screen.dialog, 'lookbook-import-row-kb-clan')).toBeNull();
    expect(tick(screen.dialog, 'kb-lin').checked).toBe(true);
    expect(tick(screen.dialog, 'kb-wei').checked).toBe(true);
    expect(text(screen.dialog, 'lookbook-import-ok-btn')).toBe(label(world, 2));
  });

  it('lists the subjects of the kind that was asked for', async () => {
    createLookbookWorld();
    const screen = await mount();

    await open(screen, 'location');

    expect(find(screen.dialog, 'lookbook-import-row-kb-city')).not.toBeNull();
    expect(find(screen.dialog, 'lookbook-import-row-kb-lin')).toBeNull();
  });

  it('leaves out the subjects that are already in the lookbook', async () => {
    createLookbookWorld({
      book: lookbookBook([lookbookEntry('e-1', 'character', 'Lin', { kbId: 'kb-lin' })]),
    });
    const screen = await mount();

    await open(screen);

    expect(find(screen.dialog, 'lookbook-import-row-kb-lin')).toBeNull();
    expect(find(screen.dialog, 'lookbook-import-row-kb-wei')).not.toBeNull();
  });

  it('says so and cannot import when nothing is left', async () => {
    const world = createLookbookWorld({
      book: lookbookBook([
        lookbookEntry('e-1', 'character', 'Lin', { kbId: 'kb-lin' }),
        lookbookEntry('e-2', 'character', 'Wei', { kbId: 'kb-wei' }),
      ]),
    });
    const screen = await mount();

    await open(screen);

    expect(text(screen.dialog, 'lookbook-import-empty')).toBe(
      world.language.translate('lookbook.import.empty'),
    );
    expect(isDisabled(screen.dialog, 'lookbook-import-ok-btn')).toBe(true);
  });

  it('counts the subjects that stay ticked and can tick or untick them all', async () => {
    const world = createLookbookWorld();
    const screen = await mount();
    await open(screen);

    await press(screen.dialog, 'lookbook-import-input-kb-wei');

    expect(text(screen.dialog, 'lookbook-import-ok-btn')).toBe(label(world, 1));

    const selectAll = find(screen.dialog, 'lookbook-import-all')?.querySelector('input');
    selectAll?.click();
    await flush(screen.dialog);
    expect(tick(screen.dialog, 'kb-lin').checked).toBe(true);
    expect(tick(screen.dialog, 'kb-wei').checked).toBe(true);

    selectAll?.click();
    await flush(screen.dialog);
    expect(tick(screen.dialog, 'kb-lin').checked).toBe(false);
    expect(isDisabled(screen.dialog, 'lookbook-import-ok-btn')).toBe(true);
  });

  it('imports the ticked subjects with their looks as the description', async () => {
    const world = createLookbookWorld();
    const screen = await mount();
    await open(screen);
    await press(screen.dialog, 'lookbook-import-input-kb-wei');

    await press(screen.dialog, 'lookbook-import-ok-btn');

    expect(find(screen.dialog, 'lookbook-import-modal')).toBeNull();
    await eventually(screen.board, () => expect(text(screen.board, 'lb-entry-name')).toBe('Lin'));
    const description = LIN_LOOKS.join('\n');
    await eventually(screen.board, () => expect(world.lookbook.book?.entries).toHaveLength(1));
    expect(world.lookbook.book).toMatchObject({
      seq: 1,
      entries: [
        {
          id: 'e-1',
          kind: 'character',
          kbId: 'kb-lin',
          name: 'Lin',
          description,
          variants: [
            {
              id: 'v-1',
              base: true,
              name: world.language.translate('lookbook.base.name'),
              prompt: `Base of Lin: ${description}`,
            },
          ],
        },
      ],
    });
  });

  it('imports every subject of the kind with the first variant its kind needs', async () => {
    const world = createLookbookWorld();
    const screen = await mount();
    await open(screen);

    await press(screen.dialog, 'lookbook-import-ok-btn');

    await eventually(screen.board, () => expect(world.lookbook.book?.entries).toHaveLength(2));
    expect(world.lookbook.book?.entries.map((entry) => entry.name)).toEqual(['Lin', 'Wei']);
    expect(world.lookbook.entry('e-2')).toMatchObject({
      kbId: 'kb-wei',
      description: '',
      variants: [{ id: 'v-2', base: true, prompt: 'Base of Wei:' }],
    });
  });

  it('imports an artifact with a default variant instead of a base look', async () => {
    const world = createLookbookWorld();
    const screen = await mount();
    await open(screen, 'artifact');

    await press(screen.dialog, 'lookbook-import-ok-btn');

    await eventually(screen.board, () => expect(world.lookbook.book?.entries).toHaveLength(1));
    expect(world.lookbook.entry('e-1')).toMatchObject({
      kind: 'artifact',
      name: 'Jade Sword',
      variants: [
        {
          base: false,
          name: world.language.translate('lookbook.variant.default'),
          prompt: 'Artifact Jade Sword:',
        },
      ],
    });
  });

  it('closes without importing when cancelled', async () => {
    const world = createLookbookWorld();
    const screen = await mount();
    await open(screen);

    await press(screen.dialog, 'lookbook-import-cancel-btn');

    expect(find(screen.dialog, 'lookbook-import-modal')).toBeNull();
    expect(world.ipc.called('lookbook_save')).toBe(0);
    expect(find(screen.board, 'lb-empty')).not.toBeNull();
  });
});
