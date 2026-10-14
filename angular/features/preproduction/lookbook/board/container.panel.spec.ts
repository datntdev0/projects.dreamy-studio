import { ComponentFixture, TestBed } from '@angular/core/testing';
import { projectTabId } from '@layout/layout.models';
import { TabsService } from '@layout/tabs.service';
import { LookbookEntry, LookbookImage } from '@services/models/lookbook.models';
import { describe, expect, it } from 'vitest';

import { deferred } from '../../../../testing/deferred';
import { commit, eventually, find, flush, isDisabled, press, text } from '../../../../testing/dom';
import { type } from '../../../../testing/dom';
import {
  baseVariant,
  createLookbookWorld,
  libraryPhoto,
} from '../../../../testing/lookbook-fixtures';
import { LIBRARY_IMAGE_ID, LOOKBOOK_PROJECT_ID } from '../../../../testing/lookbook-fixtures';
import { lookbookBook, lookbookEntry, lookbookGroup } from '../../../../testing/lookbook-fixtures';
import { lookbookVariant, lookbookVersion } from '../../../../testing/lookbook-fixtures';
import {
  LookbookWorld,
  PICKED_FILE,
  RANDOM_DESCRIPTION,
} from '../../../../testing/lookbook-fixtures';
import { enterWorkspace } from '../../../../testing/novel-fixtures';
import { pressKey } from '../../../../testing/scripting-fixtures';
import { lastToast } from '../../../../testing/toasts';
import { LookbookImportDialog } from '../_dialogs/import.dialog';
import { LookbookLibraryDialog } from '../_dialogs/library.dialog';
import { LookbookPreviewDialog } from '../_dialogs/preview.dialog';
import { LookbookService } from '../lookbook.service';
import { LookbookBoardPanel } from './container.panel';

interface Screen {
  board: ComponentFixture<LookbookBoardPanel>;
  importer: ComponentFixture<LookbookImportDialog>;
  library: ComponentFixture<LookbookLibraryDialog>;
  preview: ComponentFixture<LookbookPreviewDialog>;
}

const LIN_DESCRIPTION = 'A tall ranger';

function ranger(entryPartial: Partial<LookbookEntry> = {}): LookbookEntry {
  return lookbookEntry('e-1', 'character', 'Lin', {
    description: LIN_DESCRIPTION,
    variants: [baseVariant('v-1')],
    ...entryPartial,
  });
}

function drawnRanger(): LookbookEntry {
  return ranger({
    variants: [
      baseVariant('v-1', { versions: [lookbookVersion(1, 'assets/base.png')] }),
      lookbookVariant('v-2', 'Winter coat', { description: 'Fur coat' }),
    ],
  });
}

async function mount(): Promise<Screen> {
  await enterWorkspace();
  const board = TestBed.createComponent(LookbookBoardPanel);
  board.componentRef.setInput('projectId', LOOKBOOK_PROJECT_ID);
  const importer = TestBed.createComponent(LookbookImportDialog);
  const library = TestBed.createComponent(LookbookLibraryDialog);
  const preview = TestBed.createComponent(LookbookPreviewDialog);
  await TestBed.inject(LookbookService).ensureLoaded(LOOKBOOK_PROJECT_ID);
  for (const fixture of [board, importer, library, preview]) {
    await flush(fixture);
  }
  await eventually(board, () => expect(find(board, 'lb-root')).not.toBeNull());
  return { board, importer, library, preview };
}

function requestOf(world: LookbookWorld, command: string): Record<string, unknown> {
  return world.ipc.lastArgs(command)?.['request'] as Record<string, unknown>;
}

function imageSrc(fixture: ComponentFixture<unknown>, testId: string): string | null {
  return find(fixture, testId)?.getAttribute('src') ?? null;
}

describe('LookbookBoardPanel', () => {
  it('offers to import or create entries when the lookbook is empty', async () => {
    const world = createLookbookWorld();
    const { board } = await mount();

    expect(find(board, 'lb-empty')).not.toBeNull();
    expect(isDisabled(board, 'lb-empty-import-btn')).toBe(false);
    expect(text(board, 'lb-tab-character')).toContain('0');
    expect(text(board, 'lb-entry-import-btn')).toContain('(2)');
    expect(world.ipc.lastArgs('lookbook_get')).toEqual({ projectId: LOOKBOOK_PROJECT_ID });
  });

  it('counts what is left to import on every tab', async () => {
    createLookbookWorld();
    const { board } = await mount();

    await press(board, 'lb-tab-location');
    expect(text(board, 'lb-entry-import-btn')).toContain('(1)');
    await press(board, 'lb-tab-artifact');
    expect(text(board, 'lb-entry-import-btn')).toContain('(1)');
  });

  it('drops the subjects that are already in the lookbook from the import count', async () => {
    createLookbookWorld({
      book: lookbookBook([ranger({ kbId: 'kb-lin' })]),
    });
    const { board } = await mount();

    expect(text(board, 'lb-entry-import-btn')).toContain('(1)');
  });

  it('opens the import dialog for the current kind', async () => {
    createLookbookWorld();
    const { board, importer } = await mount();

    await press(board, 'lb-empty-import-btn');
    await flush(importer);

    expect(find(importer, 'lookbook-import-modal')).not.toBeNull();
    expect(find(importer, 'lookbook-import-row-kb-lin')).not.toBeNull();
    expect(find(importer, 'lookbook-import-row-kb-city')).toBeNull();
  });

  it('creates a character with a base look by hand', async () => {
    const world = createLookbookWorld();
    const { board } = await mount();

    await press(board, 'lb-empty-create-btn');

    expect(text(board, 'lb-entry-name')).toBe(world.language.translate('lookbook.new.character'));
    expect(find(board, 'lb-base-hint-v-1')).not.toBeNull();
    await eventually(board, () => expect(world.lookbook.book?.entries).toHaveLength(1));
    expect(world.lookbook.book).toMatchObject({
      seq: 1,
      entries: [
        {
          id: 'e-1',
          kind: 'character',
          variants: [
            { id: 'v-1', base: true, name: world.language.translate('lookbook.base.name') },
          ],
        },
      ],
    });
  });

  it('gives an artifact one default variant and no base look', async () => {
    const world = createLookbookWorld();
    const { board } = await mount();
    await press(board, 'lb-tab-artifact');

    await press(board, 'lb-empty-create-btn');

    expect(find(board, 'lb-card-v-1')).not.toBeNull();
    expect(find(board, 'lb-base-hint-v-1')).toBeNull();
    await eventually(board, () => expect(world.lookbook.book?.entries).toHaveLength(1));
    expect(world.lookbook.variant('e-1', 'v-1')).toMatchObject({
      base: false,
      name: world.language.translate('lookbook.variant.default'),
    });
  });

  it('reports a lookbook that cannot be loaded', async () => {
    const world = createLookbookWorld();
    world.ipc.fail('lookbook_get', { code: 'io', detail: 'disk is gone' });

    await mount();

    expect(lastToast(world.toasts)).toMatchObject({
      message: `${world.language.translate('lookbook.toast.loadFailed')} disk is gone`,
      tone: 'danger',
    });
  });

  it('reports a lookbook that cannot be saved', async () => {
    const world = createLookbookWorld();
    world.ipc.fail('lookbook_save', { code: 'io', detail: 'disk is full' });
    const { board } = await mount();

    await press(board, 'lb-empty-create-btn');

    await eventually(board, () =>
      expect(lastToast(world.toasts)).toMatchObject({
        message: `${world.language.translate('lookbook.toast.saveFailed')} disk is full`,
        tone: 'danger',
      }),
    );
  });

  it('goes back to the project tab', async () => {
    createLookbookWorld();
    const { board } = await mount();

    await press(board, 'lb-back-btn');

    expect(TestBed.inject(TabsService).activeId()).toBe(projectTabId(LOOKBOOK_PROJECT_ID));
  });

  describe('rail', () => {
    function groupedBook() {
      return lookbookBook(
        [
          ranger({ groupId: 'g-1' }),
          lookbookEntry('e-2', 'character', 'Wei', {
            variants: [baseVariant('v-3', { versions: [lookbookVersion(1)] })],
          }),
        ],
        { groups: [lookbookGroup('g-1', 'character', 'Heroes')] },
      );
    }

    it('lists entries per group with how many variants are drawn', async () => {
      const world = createLookbookWorld({ book: groupedBook() });
      const { board } = await mount();

      expect(text(board, 'lb-grp-name-g-1')).toBe('Heroes');
      expect(text(board, 'lb-grp-g-1')).toContain('1');
      expect(find(board, 'lb-grp-none')).not.toBeNull();
      expect(text(board, 'lb-entry-e-1')).toContain(
        world.language.translate('lookbook.rail.variants', { done: 0, total: 1 }),
      );
      expect(text(board, 'lb-entry-e-2')).toContain(
        world.language.translate('lookbook.rail.variants', { done: 1, total: 1 }),
      );
      expect(text(board, 'lb-rail-count')).toBe(
        world.language.translate('common.doneTotalDone', { done: 1, total: 2 }),
      );
    });

    it('shows the entry that is picked on the rail', async () => {
      createLookbookWorld({ book: groupedBook() });
      const { board } = await mount();
      expect(text(board, 'lb-entry-name')).toBe('Lin');

      await press(board, 'lb-entry-e-2');

      expect(text(board, 'lb-entry-name')).toBe('Wei');
    });

    it('adds a group and names it on the spot', async () => {
      const world = createLookbookWorld({ book: groupedBook() });
      const { board } = await mount();

      await press(board, 'lb-group-add-btn');
      await type(board, 'lb-grp-input-g-11', 'Sorcerers');
      await pressKey(board, 'lb-grp-input-g-11', 'Enter');

      expect(text(board, 'lb-grp-name-g-11')).toBe('Sorcerers');
      await eventually(board, () => expect(world.lookbook.book?.groups).toHaveLength(2));
      expect(world.lookbook.book?.groups.at(-1)).toEqual({
        id: 'g-11',
        kind: 'character',
        name: 'Sorcerers',
      });
    });

    it('renames a group and keeps the old name when the new one is blank', async () => {
      const world = createLookbookWorld({ book: groupedBook() });
      const { board } = await mount();

      await press(board, 'lb-grp-rename-g-1');
      await type(board, 'lb-grp-input-g-1', '  Rangers ');
      await pressKey(board, 'lb-grp-input-g-1', 'Enter');
      await eventually(board, () => expect(text(board, 'lb-grp-name-g-1')).toBe('Rangers'));

      await press(board, 'lb-grp-rename-g-1');
      await type(board, 'lb-grp-input-g-1', '   ');
      await pressKey(board, 'lb-grp-input-g-1', 'Enter');

      expect(text(board, 'lb-grp-name-g-1')).toBe('Rangers');
      expect(world.lookbook.book?.groups[0].name).toBe('Rangers');
    });

    it('keeps the group name when the rename is cancelled', async () => {
      createLookbookWorld({ book: groupedBook() });
      const { board } = await mount();

      await press(board, 'lb-grp-rename-g-1');
      await type(board, 'lb-grp-input-g-1', 'Elsewhere');
      await pressKey(board, 'lb-grp-input-g-1', 'Escape');

      expect(text(board, 'lb-grp-name-g-1')).toBe('Heroes');
    });

    it('ungroups the entries of a group that is removed', async () => {
      const world = createLookbookWorld({ book: groupedBook() });
      const { board } = await mount();

      await press(board, 'lb-grp-remove-g-1');

      expect(find(board, 'lb-grp-g-1')).toBeNull();
      await eventually(board, () => expect(world.lookbook.book?.groups).toHaveLength(0));
      expect(world.lookbook.entry('e-1')?.groupId).toBeNull();
      expect(text(board, 'lb-grp-none')).toContain('2');
    });
  });

  describe('variants', () => {
    it('adds a variant and selects it', async () => {
      const world = createLookbookWorld({ book: lookbookBook([ranger()]) });
      const { board } = await mount();

      await press(board, 'lb-variant-add-btn');

      const name = find(board, 'lb-vname-v-11') as HTMLInputElement;
      expect(name.value).toBe(world.language.translate('lookbook.new.variant'));
      expect(find(board, 'lb-card-v-11')?.classList.contains('is-sel')).toBe(true);
      await eventually(board, () => expect(world.lookbook.entry('e-1')?.variants).toHaveLength(2));
    });

    it('asks for the base look before an outfit can be drawn', async () => {
      const world = createLookbookWorld({ book: lookbookBook([ranger()]) });
      const { board } = await mount();
      await press(board, 'lb-variant-add-btn');

      expect(isDisabled(board, 'lb-gen-v-11')).toBe(true);
      expect(find(board, 'lb-gen-v-11')?.getAttribute('title')).toBe(
        world.language.translate('lookbook.base.needed'),
      );
      expect(isDisabled(board, 'lb-gen-v-1')).toBe(false);
    });

    it('renames an outfit and keeps the name when it is blanked', async () => {
      const world = createLookbookWorld({ book: lookbookBook([drawnRanger()]) });
      const { board } = await mount();

      await type(board, 'lb-vname-v-2', ' Summer coat ');
      await commit(board, 'lb-vname-v-2');
      await eventually(board, () =>
        expect(world.lookbook.variant('e-1', 'v-2')?.name).toBe('Summer coat'),
      );

      await type(board, 'lb-vname-v-2', '   ');
      await commit(board, 'lb-vname-v-2');

      expect((find(board, 'lb-vname-v-2') as HTMLInputElement).value).toBe('Summer coat');
    });

    it('removes an outfit but never the base look', async () => {
      const world = createLookbookWorld({ book: lookbookBook([drawnRanger()]) });
      const { board } = await mount();
      expect(find(board, 'lb-remove-v-1')).toBeNull();

      await press(board, 'lb-remove-v-2');

      expect(find(board, 'lb-card-v-2')).toBeNull();
      await eventually(board, () => expect(world.lookbook.entry('e-1')?.variants).toHaveLength(1));
    });

    it('keeps the only variant of an artifact', async () => {
      createLookbookWorld({
        book: lookbookBook([
          lookbookEntry('e-5', 'artifact', 'Jade Sword', {
            variants: [lookbookVariant('v-5', 'Default')],
          }),
        ]),
      });
      const { board } = await mount();
      await press(board, 'lb-tab-artifact');

      expect(isDisabled(board, 'lb-remove-v-5')).toBe(true);
    });

    it('saves a prompt that was typed and rebuilds it from the description', async () => {
      const world = createLookbookWorld({ book: lookbookBook([ranger()]) });
      const { board } = await mount();

      await type(board, 'lb-prompt-input-v-1', 'Draw a ranger');
      await commit(board, 'lb-prompt-input-v-1');
      await eventually(board, () =>
        expect(world.lookbook.variant('e-1', 'v-1')?.prompt).toBe('Draw a ranger'),
      );

      await press(board, 'lb-build-v-1');

      await eventually(board, () =>
        expect((find(board, 'lb-prompt-input-v-1') as HTMLTextAreaElement).value).toBe(
          `Base of Lin: ${LIN_DESCRIPTION}`,
        ),
      );
    });

    it('shows the cover of the entry from its first drawn outfit', async () => {
      createLookbookWorld({
        book: lookbookBook([
          ranger({
            variants: [
              baseVariant('v-1', { versions: [lookbookVersion(1, 'assets/base.png')] }),
              lookbookVariant('v-2', 'Coat', { versions: [lookbookVersion(1, 'assets/coat.png')] }),
            ],
          }),
        ]),
      });
      const { board } = await mount();

      expect(find(board, 'lookbook-entry-head')?.querySelector('img')?.getAttribute('src')).toBe(
        'assets/coat.png',
      );
    });
  });

  describe('images', () => {
    it('draws the base look and attaches it as the first version', async () => {
      const world = createLookbookWorld({ book: lookbookBook([ranger()]) });
      const { board } = await mount();

      await press(board, 'lb-gen-v-1');

      await eventually(board, () => expect(find(board, 'lb-img-v-1')).not.toBeNull());
      expect(requestOf(world, 'lookbook_generate')).toEqual({
        projectId: LOOKBOOK_PROJECT_ID,
        entryId: 'e-1',
        variantId: 'v-1',
        engine: 'codex',
        prompt: `Base of Lin: ${LIN_DESCRIPTION}`,
        referencePath: null,
      });
      expect(imageSrc(board, 'lb-img-v-1')).toBe('assets/gen-1.png');
      expect(find(board, 'lb-ver-v-1-1')).not.toBeNull();
      await eventually(board, () =>
        expect(world.lookbook.variant('e-1', 'v-1')).toMatchObject({
          active: 1,
          prompt: `Base of Lin: ${LIN_DESCRIPTION}`,
          versions: [{ no: 1, path: 'assets/gen-1.png', source: 'generated' }],
        }),
      );
    });

    it('draws an outfit from the base image and keeps every version', async () => {
      const world = createLookbookWorld({ book: lookbookBook([drawnRanger()]) });
      const { board } = await mount();
      expect(find(board, 'lb-base-ref-v-2')).not.toBeNull();

      await press(board, 'lb-gen-v-2');
      await eventually(board, () => expect(find(board, 'lb-ver-v-2-1')).not.toBeNull());
      await press(board, 'lb-gen-v-2');
      await eventually(board, () => expect(find(board, 'lb-ver-v-2-2')).not.toBeNull());

      expect(requestOf(world, 'lookbook_generate')).toMatchObject({
        variantId: 'v-2',
        prompt: 'Outfit Winter coat of Lin: Fur coat',
        referencePath: 'assets/base.png',
      });
      expect(imageSrc(board, 'lb-img-v-2')).toBe('assets/gen-2.png');

      await press(board, 'lb-ver-v-2-1');

      expect(imageSrc(board, 'lb-img-v-2')).toBe('assets/gen-1.png');
      expect(find(board, 'lb-ver-v-2-1')?.classList.contains('is-active')).toBe(true);
      await eventually(board, () => expect(world.lookbook.variant('e-1', 'v-2')?.active).toBe(1));
      expect(world.lookbook.variant('e-1', 'v-2')?.versions).toHaveLength(2);
    });

    it('does not start a second run while an image is being drawn', async () => {
      const world = createLookbookWorld({ book: lookbookBook([ranger()]) });
      const { board } = await mount();
      const gate = deferred<LookbookImage>();
      world.ipc.on('lookbook_generate', () => gate.promise);

      await press(board, 'lb-gen-v-1');
      await press(board, 'lb-gen-v-1');

      expect(isDisabled(board, 'lb-gen-v-1')).toBe(true);
      expect(isDisabled(board, 'lb-random-v-1')).toBe(true);
      expect(text(board, 'lb-gen-v-1')).toBe(world.language.translate('common.generating'));
      expect(world.ipc.called('lookbook_generate')).toBe(1);

      gate.resolve({ path: 'assets/late.png', at: '2026-12-03T10:00:00Z', source: 'generated' });

      await eventually(board, () => expect(imageSrc(board, 'lb-img-v-1')).toBe('assets/late.png'));
      expect(isDisabled(board, 'lb-up-v-1')).toBe(false);
    });

    it('reports an image that could not be drawn and adds no version', async () => {
      const world = createLookbookWorld({ book: lookbookBook([ranger()]) });
      const { board } = await mount();
      world.ipc.fail('lookbook_generate', { code: 'task', detail: 'agent offline' });

      await press(board, 'lb-gen-v-1');

      await eventually(board, () =>
        expect(lastToast(world.toasts)).toMatchObject({
          message: `${world.language.translate('lookbook.toast.generateFailed')} agent offline`,
          tone: 'danger',
        }),
      );
      expect(find(board, 'lb-img-v-1')).toBeNull();
      expect(isDisabled(board, 'lb-gen-v-1')).toBe(false);
    });

    it('writes a random description for the base look and draws it', async () => {
      const world = createLookbookWorld({ book: lookbookBook([ranger()]) });
      const { board } = await mount();

      await press(board, 'lb-random-v-1');

      await eventually(board, () => expect(find(board, 'lb-img-v-1')).not.toBeNull());
      expect(requestOf(world, 'lookbook_random')).toEqual({
        projectId: LOOKBOOK_PROJECT_ID,
        entryId: 'e-1',
        variantId: 'v-1',
      });
      expect(text(board, 'lb-entry-description')).toBe(RANDOM_DESCRIPTION);
      expect(requestOf(world, 'lookbook_generate')['prompt']).toBe(
        `Base of Lin: ${RANDOM_DESCRIPTION}`,
      );
    });

    it('writes a random description for an outfit instead of the entry', async () => {
      const world = createLookbookWorld({ book: lookbookBook([drawnRanger()]) });
      const { board } = await mount();

      await press(board, 'lb-random-v-2');

      await eventually(board, () => expect(find(board, 'lb-img-v-2')).not.toBeNull());
      expect(world.lookbook.variant('e-1', 'v-2')?.description).toBe(RANDOM_DESCRIPTION);
      expect(text(board, 'lb-entry-description')).toBe(LIN_DESCRIPTION);
      expect(requestOf(world, 'lookbook_generate')['prompt']).toBe(
        `Outfit Winter coat of Lin: ${RANDOM_DESCRIPTION}`,
      );
    });

    it('reports a random description that could not be written', async () => {
      const world = createLookbookWorld({ book: lookbookBook([ranger()]) });
      const { board } = await mount();
      world.ipc.fail('lookbook_random', { code: 'task', detail: 'no answer' });

      await press(board, 'lb-random-v-1');

      await eventually(board, () =>
        expect(lastToast(world.toasts)).toMatchObject({
          message: `${world.language.translate('lookbook.toast.randomFailed')} no answer`,
          tone: 'danger',
        }),
      );
      expect(world.ipc.called('lookbook_generate')).toBe(0);
      expect(isDisabled(board, 'lb-random-v-1')).toBe(false);
    });

    it('uploads the file that was picked as a new version', async () => {
      const world = createLookbookWorld({ book: lookbookBook([ranger()]) });
      const { board } = await mount();

      await press(board, 'lb-up-v-1');

      await eventually(board, () => expect(find(board, 'lb-img-v-1')).not.toBeNull());
      expect(requestOf(world, 'lookbook_import')).toEqual({
        projectId: LOOKBOOK_PROJECT_ID,
        entryId: 'e-1',
        variantId: 'v-1',
        source: { kind: 'file', path: PICKED_FILE },
      });
      await eventually(board, () =>
        expect(world.lookbook.variant('e-1', 'v-1')?.versions[0]).toMatchObject({
          path: 'assets/up-1.png',
          source: 'uploaded',
        }),
      );
    });

    it('does nothing when the file picker is dismissed', async () => {
      const world = createLookbookWorld({ book: lookbookBook([ranger()]) });
      const { board } = await mount();
      world.lookbook.picked = null;

      await press(board, 'lb-up-v-1');

      expect(world.ipc.called('lookbook_pick')).toBe(1);
      expect(world.ipc.called('lookbook_import')).toBe(0);
      expect(find(board, 'lb-img-v-1')).toBeNull();
    });

    it('reports an upload that was refused', async () => {
      const world = createLookbookWorld({ book: lookbookBook([ranger()]) });
      const { board } = await mount();
      world.ipc.fail('lookbook_import', { code: 'invalid_input', detail: 'image is too large' });

      await press(board, 'lb-up-v-1');

      await eventually(board, () =>
        expect(lastToast(world.toasts)).toMatchObject({
          message: `${world.language.translate('lookbook.toast.importFailed')} image is too large`,
          tone: 'danger',
        }),
      );
      expect(find(board, 'lb-img-v-1')).toBeNull();
    });
  });

  describe('library', () => {
    function libraryWorld() {
      return createLookbookWorld({
        book: lookbookBook([ranger()]),
        libraryImages: [
          libraryPhoto(LIBRARY_IMAGE_ID, 'forest.png'),
          libraryPhoto(12, 'castle.png'),
        ],
      });
    }

    async function openLibrary(screen: Screen): Promise<void> {
      await press(screen.board, 'lb-pick-v-1');
      await flush(screen.library);
      await eventually(screen.library, () =>
        expect(find(screen.library, `lookbook-library-item-${LIBRARY_IMAGE_ID}`)).not.toBeNull(),
      );
    }

    it('lists the images of the library and imports the one that is picked', async () => {
      const world = libraryWorld();
      const screen = await mount();
      await openLibrary(screen);
      expect(find(screen.library, 'lookbook-library-item-12')).not.toBeNull();
      expect(isDisabled(screen.library, 'lookbook-library-ok-btn')).toBe(true);

      await press(screen.library, `lookbook-library-item-${LIBRARY_IMAGE_ID}`);
      expect(isDisabled(screen.library, 'lookbook-library-ok-btn')).toBe(false);
      await press(screen.library, 'lookbook-library-ok-btn');

      expect(find(screen.library, 'lookbook-library-modal')).toBeNull();
      await eventually(screen.board, () => expect(find(screen.board, 'lb-img-v-1')).not.toBeNull());
      expect(requestOf(world, 'lookbook_import')).toEqual({
        projectId: LOOKBOOK_PROJECT_ID,
        entryId: 'e-1',
        variantId: 'v-1',
        source: { kind: 'library', imageId: LIBRARY_IMAGE_ID },
      });
      await eventually(screen.board, () =>
        expect(world.lookbook.variant('e-1', 'v-1')?.versions[0].source).toBe('library'),
      );
    });

    it('closes without importing when cancelled', async () => {
      const world = libraryWorld();
      const screen = await mount();
      await openLibrary(screen);

      await press(screen.library, 'lookbook-library-cancel-btn');

      expect(find(screen.library, 'lookbook-library-modal')).toBeNull();
      expect(world.ipc.called('lookbook_import')).toBe(0);
    });

    it('says so when the library has no image', async () => {
      createLookbookWorld({ book: lookbookBook([ranger()]) });
      const screen = await mount();

      await press(screen.board, 'lb-pick-v-1');
      await flush(screen.library);

      await eventually(screen.library, () =>
        expect(find(screen.library, 'lookbook-library-empty')).not.toBeNull(),
      );
    });
  });

  describe('preview', () => {
    function twoVersions() {
      return lookbookBook([
        ranger({
          variants: [
            baseVariant('v-1', {
              versions: [lookbookVersion(1, 'assets/a.png'), lookbookVersion(2, 'assets/b.png')],
            }),
          ],
        }),
      ]);
    }

    it('shows the active version in full and lets another version be chosen', async () => {
      createLookbookWorld({ book: twoVersions() });
      const screen = await mount();

      await press(screen.board, 'lb-view-v-1');
      await flush(screen.preview);

      expect(imageSrc(screen.preview, 'lookbook-preview-img')).toBe('assets/b.png');
      expect(find(screen.preview, 'lookbook-preview-versions')).not.toBeNull();

      await press(screen.preview, 'lookbook-preview-version-1');

      expect(imageSrc(screen.preview, 'lookbook-preview-img')).toBe('assets/a.png');
    });

    it('has no version strip for an image with a single version', async () => {
      createLookbookWorld({
        book: lookbookBook([
          ranger({ variants: [baseVariant('v-1', { versions: [lookbookVersion(1)] })] }),
        ]),
      });
      const screen = await mount();

      await press(screen.board, 'lb-view-v-1');
      await flush(screen.preview);

      expect(find(screen.preview, 'lookbook-preview-img')).not.toBeNull();
      expect(find(screen.preview, 'lookbook-preview-versions')).toBeNull();
    });
  });
});
