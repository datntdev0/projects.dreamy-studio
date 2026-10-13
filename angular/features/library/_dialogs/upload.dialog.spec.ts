import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AssetCheck } from '@services/models/library.models';
import { describe, expect, it } from 'vitest';

import { all, eventually, find, flush, isDisabled, pick, press } from '../../../testing/dom';
import { text, type } from '../../../testing/dom';
import { enterLibrary, libraryImage, librarySound } from '../../../testing/library-fixtures';
import { createLibraryWorld, LibraryWorld } from '../../../testing/library-fixtures';
import { LibraryDialogsService } from '../library.dialogs.service';
import { UploadKind } from '../library.models';
import { LibraryUploadDialog } from './upload.dialog';

const MEGABYTE = 1024 * 1024;

const OK_PATH = 'C:/in/ok.png';

const CHECKS: Record<string, AssetCheck> = {
  'C:/in/big.png': check('C:/in/big.png', 'big.png', 30 * MEGABYTE, 'error', 'too_large'),
  'C:/in/notes.txt': check('C:/in/notes.txt', 'notes.txt', 120, 'error', 'unsupported'),
  'C:/in/dup.png': check('C:/in/dup.png', 'dup.png', 2048, 'warn', 'duplicate_name'),
  [OK_PATH]: check(OK_PATH, 'ok.png', 2048, 'ok'),
};

const INVALID_PATHS = ['C:/in/big.png', 'C:/in/notes.txt'];

function check(
  path: string,
  name: string,
  size: number,
  status: AssetCheck['status'],
  code?: AssetCheck['code'],
): AssetCheck {
  return { path, name, size, status, code };
}

function inspectPaths(args: Record<string, unknown> | undefined): AssetCheck[] {
  return (args?.['paths'] as string[]).map(checkOf);
}

function checkOf(path: string): AssetCheck {
  return CHECKS[path];
}

function createWorld(): LibraryWorld {
  const world = createLibraryWorld();
  world.ipc
    .on('library_image_inspect', inspectPaths)
    .on('library_sound_inspect', inspectPaths)
    .reply('library_image_upload', libraryImage())
    .reply('library_sound_upload', librarySound());
  return world;
}

async function open(
  paths: string[],
  kind: UploadKind = 'image',
): Promise<ComponentFixture<LibraryUploadDialog>> {
  const fixture = TestBed.createComponent(LibraryUploadDialog);
  await enterLibrary([fixture]);
  TestBed.inject(LibraryDialogsService).openUpload(paths, kind);
  await flush(fixture);
  await eventually(fixture, () =>
    expect(find(fixture, 'library-upload-dialog-file-name')).not.toBeNull(),
  );
  await eventually(fixture, () => expect(rowStatuses(fixture)).not.toContain(''));
  return fixture;
}

function tagNumber(_: unknown, index: number): string {
  return `tag-${index}`;
}

function rowStatuses(fixture: ComponentFixture<LibraryUploadDialog>): string[] {
  return all(fixture, 'library-upload-dialog-status-badge').map(badgeText);
}

function badgeText(badge: HTMLElement): string {
  return badge.textContent?.trim() ?? '';
}

function messagesByName(fixture: ComponentFixture<LibraryUploadDialog>): Record<string, string> {
  const messages: Record<string, string> = {};
  for (const row of all(fixture, 'library-upload-dialog-queue-row')) {
    const name = row.querySelector('[data-testid="library-upload-dialog-file-name"]');
    const message = row.querySelector('[data-testid="library-upload-dialog-file-message"]');
    messages[name?.textContent?.trim() ?? ''] = message?.textContent?.trim() ?? '';
  }
  return messages;
}

async function submitWithRights(fixture: ComponentFixture<LibraryUploadDialog>): Promise<void> {
  await pick(fixture, 'library-upload-dialog-rights', 'own');
  await press(fixture, 'library-upload-dialog-submit');
}

describe('LibraryUploadDialog', () => {
  it('explains why each image file cannot be uploaded as is', async () => {
    const world = createWorld();
    const fixture = await open(['C:/in/big.png', 'C:/in/notes.txt', 'C:/in/dup.png', OK_PATH]);

    const translate = world.language.translate.bind(world.language);
    expect(messagesByName(fixture)).toEqual({
      'big.png': translate('library.upload.check.too_large', { ext: 'png' }),
      'notes.txt': translate('library.upload.check.unsupported', { ext: 'txt' }),
      'dup.png': translate('library.upload.check.duplicate_name', { ext: 'png' }),
      'ok.png': '',
    });
    expect(rowStatuses(fixture)).toEqual([
      translate('library.upload.status.invalid'),
      translate('library.upload.status.invalid'),
      translate('library.upload.status.rename'),
      translate('library.upload.status.valid'),
    ]);
  });

  it('uses the sound wording for the limits of a sound upload', async () => {
    const world = createWorld();
    const fixture = await open(['C:/in/big.png', 'C:/in/notes.txt'], 'sound');

    const translate = world.language.translate.bind(world.language);
    expect(messagesByName(fixture)).toEqual({
      'big.png': translate('library.upload.check.sound.too_large', { ext: 'png' }),
      'notes.txt': translate('library.upload.check.sound.unsupported', { ext: 'txt' }),
    });
  });

  it('blocks the upload while every file is invalid', async () => {
    const world = createWorld();
    const fixture = await open(INVALID_PATHS);

    await pick(fixture, 'library-upload-dialog-rights', 'own');
    expect(isDisabled(fixture, 'library-upload-dialog-submit')).toBe(true);
    await press(fixture, 'library-upload-dialog-submit');
    expect(world.ipc.called('library_image_upload')).toBe(0);

    world.ipc.drag('drop', [OK_PATH]);
    await eventually(fixture, () =>
      expect(isDisabled(fixture, 'library-upload-dialog-submit')).toBe(false),
    );
    await press(fixture, 'library-upload-dialog-submit');
    await eventually(fixture, () =>
      expect(find(fixture, 'library-upload-dialog-panel')).toBeNull(),
    );
    expect(world.ipc.argsOf('library_image_upload')).toEqual([
      { path: OK_PATH, input: { tags: [], rights: 'own' } },
    ]);
  });

  it('uploads a file that will be renamed because its name is taken', async () => {
    const world = createWorld();
    const fixture = await open(['C:/in/dup.png']);

    await submitWithRights(fixture);

    await eventually(fixture, () =>
      expect(find(fixture, 'library-upload-dialog-panel')).toBeNull(),
    );
    expect(world.ipc.called('library_image_upload')).toBe(1);
  });

  it('normalizes the comma separated tags before uploading', async () => {
    const world = createWorld();
    const fixture = await open([OK_PATH]);

    await type(fixture, 'library-upload-dialog-tags', ' Forest Night, #Hero ,forest-night,, X Y ');
    await submitWithRights(fixture);

    await eventually(fixture, () =>
      expect(find(fixture, 'library-upload-dialog-panel')).toBeNull(),
    );
    expect(world.ipc.lastArgs('library_image_upload')).toEqual({
      path: OK_PATH,
      input: { tags: ['forest-night', 'hero', 'x-y'], rights: 'own' },
    });
  });

  it('cuts long tags to 24 characters and keeps at most 12 tags', async () => {
    const world = createWorld();
    const fixture = await open([OK_PATH]);
    const many = Array.from({ length: 14 }, tagNumber).join(',');

    await type(fixture, 'library-upload-dialog-tags', `${'a'.repeat(30)},${many}`);
    await submitWithRights(fixture);

    await eventually(fixture, () =>
      expect(find(fixture, 'library-upload-dialog-panel')).toBeNull(),
    );
    const input = world.ipc.lastArgs('library_image_upload')?.['input'] as { tags: string[] };
    expect(input.tags).toHaveLength(12);
    expect(input.tags[0]).toBe('a'.repeat(24));
  });

  it('shows the failure of a single file and keeps the dialog open', async () => {
    const world = createWorld();
    world.ipc.fail('library_image_upload', { code: 'image_unreadable', detail: 'broken' });
    const fixture = await open([OK_PATH]);

    await submitWithRights(fixture);

    expect(messagesByName(fixture)['ok.png']).toBe(
      world.language.translate('library.error.imageUnreadable'),
    );
    expect(text(fixture, 'library-upload-dialog-status-badge')).toBe(
      world.language.translate('library.upload.status.error'),
    );
  });
});
