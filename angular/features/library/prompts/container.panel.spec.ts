import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LibraryPrompt, PromptCreateInput } from '@services/models/library.models';
import { describe, expect, it } from 'vitest';

import { all, eventually, find, flush, pick, press, text, type } from '../../../testing/dom';
import { createLibraryWorld, enterLibrary, libraryPrompt } from '../../../testing/library-fixtures';
import { LibraryWorld } from '../../../testing/library-fixtures';
import { LibraryUploadDialog } from '../_dialogs/upload.dialog';
import { LibraryPromptsPanel } from './container.panel';

interface Screen {
  dialog: ComponentFixture<LibraryUploadDialog>;
  panel: ComponentFixture<LibraryPromptsPanel>;
}

const WRITE_TEXT = 'Paint {{ subject }} in {{style}} with {{subject}}';

const WRITE_NAME = 'library-upload-dialog-write-name';

const WRITE_TEXT_FIELD = 'library-upload-dialog-write-text';

const WRITE_TEXT_ERROR = 'library-upload-dialog-write-text-error';

const SUBMIT = 'library-upload-dialog-submit';

const EMOJI_TEXT = 'xin chào 😀';

const SIZE_LIMIT_BYTES = 256 * 1024;

function createWorld(prompts: LibraryPrompt[] = []): LibraryWorld {
  const world = createLibraryWorld();
  world.ipc.reply('library_prompt_list', prompts).on('library_prompt_create', createdPrompt);
  return world;
}

function createdPrompt(args: Record<string, unknown> | undefined): LibraryPrompt {
  const input = args?.['input'] as PromptCreateInput;
  return libraryPrompt({ id: 9, name: input.name, kind: input.kind, text: input.text });
}

async function mount(): Promise<Screen> {
  const panel = TestBed.createComponent(LibraryPromptsPanel);
  const dialog = TestBed.createComponent(LibraryUploadDialog);
  await enterLibrary([panel, dialog]);
  return { dialog, panel };
}

async function openWriteDialog(screen: Screen): Promise<void> {
  await press(screen.panel, 'library-prompts-empty-write');
  await flush(screen.dialog);
  await eventually(screen.dialog, () => expect(find(screen.dialog, WRITE_NAME)).not.toBeNull());
}

async function fillAndSave(screen: Screen, name: string, content: string): Promise<void> {
  await type(screen.dialog, WRITE_NAME, name);
  await type(screen.dialog, WRITE_TEXT_FIELD, content);
  await pick(screen.dialog, 'library-upload-dialog-rights', 'own');
  await press(screen.dialog, SUBMIT);
}

function textErrorShown(screen: Screen): boolean {
  return find(screen.dialog, WRITE_TEXT_ERROR)?.hidden === false;
}

describe('LibraryPromptsPanel', () => {
  it('writes a new prompt and lists it with its character count', async () => {
    const world = createWorld();
    const screen = await mount();
    expect(find(screen.panel, 'library-prompts-empty')).not.toBeNull();
    await openWriteDialog(screen);

    await fillAndSave(screen, ' Portrait ', WRITE_TEXT);

    await eventually(screen.dialog, () =>
      expect(find(screen.dialog, 'library-upload-dialog-panel')).toBeNull(),
    );
    expect(world.ipc.lastArgs('library_prompt_create')).toEqual({
      input: { name: 'Portrait', kind: 'general', text: WRITE_TEXT, tags: [], rights: 'own' },
    });
    await eventually(screen.panel, () =>
      expect(text(screen.panel, 'library-prompts-table-name-text')).toBe('Portrait'),
    );
    expect(find(screen.panel, 'library-prompts-empty')).toBeNull();
  });

  it('lists the variables found in the prompt text once each', async () => {
    const world = createWorld();
    const screen = await mount();
    await openWriteDialog(screen);
    const variables = 'library-upload-dialog-write-variables';
    expect(text(screen.dialog, variables)).toBe(
      world.language.translate('library.promptWrite.noVariables'),
    );

    await type(screen.dialog, WRITE_TEXT_FIELD, WRITE_TEXT);

    expect(text(screen.dialog, variables)).toBe(
      world.language.translate('library.promptWrite.variables', { vars: 'subject, style' }),
    );
  });

  it('counts characters rather than bytes or UTF-16 units', async () => {
    const world = createWorld([libraryPrompt({ text: EMOJI_TEXT })]);
    const screen = await mount();

    await eventually(screen.panel, () =>
      expect(find(screen.panel, 'library-prompts-table-length')).not.toBeNull(),
    );

    expect(EMOJI_TEXT.length).toBe(11);
    expect(text(screen.panel, 'library-prompts-table-length')).toBe(
      world.language.translate('common.countCharacters', { count: 10 }),
    );
    expect(all(screen.panel, 'library-prompts-table-name-text')).toHaveLength(1);
  });

  it('accepts a prompt of exactly 256 KB even when it has fewer characters', async () => {
    const world = createWorld();
    const screen = await mount();
    await openWriteDialog(screen);
    const content = 'é'.repeat(SIZE_LIMIT_BYTES / 2);

    await fillAndSave(screen, 'Large', content);

    await eventually(screen.dialog, () =>
      expect(find(screen.dialog, 'library-upload-dialog-panel')).toBeNull(),
    );
    expect(world.ipc.called('library_prompt_create')).toBe(1);
  });

  it('warns and refuses a prompt over 256 KB', async () => {
    const world = createWorld();
    const screen = await mount();
    await openWriteDialog(screen);
    const content = 'é'.repeat(SIZE_LIMIT_BYTES / 2 + 1);
    expect(textErrorShown(screen)).toBe(false);

    await fillAndSave(screen, 'Too large', content);

    expect(textErrorShown(screen)).toBe(true);
    expect(text(screen.dialog, WRITE_TEXT_ERROR)).toBe(
      world.language.translate('library.promptWrite.textTooLarge'),
    );
    expect(world.ipc.called('library_prompt_create')).toBe(0);
    expect(find(screen.dialog, 'library-upload-dialog-panel')).not.toBeNull();
  });
});
