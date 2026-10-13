import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LibraryPronunciation } from '@services/models/library.models';
import { describe, expect, it } from 'vitest';

import { eventually, find, flush, isDisabled, press, type } from '../../../testing/dom';
import { CREATED_AT, createLibraryWorld, enterLibrary } from '../../../testing/library-fixtures';
import { LibraryWorld } from '../../../testing/library-fixtures';
import { LibraryPronunciationService } from '../library.pronunciations.service';
import { LibraryPronunciationDialog } from './pronunciation.dialog';

const TERM = 'library-pronunciation-dialog-term';

const PRONUNCIATION = 'library-pronunciation-dialog-pronunciation';

const SUBMIT = 'library-pronunciation-dialog-submit';

const DUPLICATE = 'library-pronunciation-dialog-duplicate';

const CASE = 'library-pronunciation-dialog-case';

const GLOBAL_ENTRY = entry(1, 'Alice', 'a-lis', 'global', []);

const VOICE_ENTRY = entry(2, 'Bob', 'bob', 'voices', [7]);

function entry(
  id: number,
  term: string,
  pronunciation: string,
  scope: LibraryPronunciation['scope'],
  voiceIds: number[],
): LibraryPronunciation {
  return {
    id,
    term,
    pronunciation,
    note: '',
    caseSensitive: false,
    enabled: true,
    scope,
    voiceIds,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  };
}

function createWorld(): LibraryWorld {
  const world = createLibraryWorld();
  world.ipc.reply('library_pronunciation_list', [GLOBAL_ENTRY, VOICE_ENTRY]);
  world.ipc.on('library_pronunciation_create', createdEntry);
  return world;
}

function createdEntry(args: Record<string, unknown> | undefined): LibraryPronunciation {
  const input = args?.['input'] as Pick<LibraryPronunciation, 'term' | 'pronunciation' | 'note'>;
  return { ...entry(3, input.term, input.pronunciation, 'global', []), note: input.note };
}

async function open(): Promise<ComponentFixture<LibraryPronunciationDialog>> {
  const fixture = TestBed.createComponent(LibraryPronunciationDialog);
  await enterLibrary([fixture]);
  const pronunciations = TestBed.inject(LibraryPronunciationService);
  await pronunciations.ensureLoaded();
  pronunciations.openCreate();
  await flush(fixture);
  await eventually(fixture, () =>
    expect(find(fixture, 'library-pronunciation-dialog-panel')).not.toBeNull(),
  );
  return fixture;
}

describe('LibraryPronunciationDialog', () => {
  it('cannot be saved until both the term and the pronunciation are filled', async () => {
    const world = createWorld();
    const fixture = await open();
    expect(isDisabled(fixture, SUBMIT)).toBe(true);

    await type(fixture, TERM, 'Charlie');
    expect(isDisabled(fixture, SUBMIT)).toBe(true);

    await type(fixture, PRONUNCIATION, '   ');
    expect(isDisabled(fixture, SUBMIT)).toBe(true);
    await press(fixture, SUBMIT);
    expect(world.ipc.called('library_pronunciation_create')).toBe(0);

    await type(fixture, TERM, '');
    await type(fixture, PRONUNCIATION, 'sa-li');
    expect(isDisabled(fixture, SUBMIT)).toBe(true);

    await type(fixture, TERM, ' Charlie ');
    expect(isDisabled(fixture, SUBMIT)).toBe(false);
  });

  it('saves a complete draft and closes the dialog', async () => {
    const world = createWorld();
    const fixture = await open();

    await type(fixture, TERM, ' Charlie ');
    await type(fixture, PRONUNCIATION, ' sa-li ');
    await press(fixture, SUBMIT);

    await eventually(fixture, () =>
      expect(find(fixture, 'library-pronunciation-dialog-panel')).toBeNull(),
    );
    expect(world.ipc.lastArgs('library_pronunciation_create')).toEqual({
      input: { term: 'Charlie', pronunciation: 'sa-li', note: '', caseSensitive: false },
    });
  });

  it('warns about a term that already applies to every voice and blocks saving', async () => {
    const world = createWorld();
    const fixture = await open();
    await type(fixture, PRONUNCIATION, 'a-li');

    await type(fixture, TERM, ' ALICE ');

    expect(find(fixture, DUPLICATE)).not.toBeNull();
    expect(isDisabled(fixture, SUBMIT)).toBe(true);
    await press(fixture, SUBMIT);
    expect(world.ipc.called('library_pronunciation_create')).toBe(0);
  });

  it('accepts the same term once the letter case matters', async () => {
    createWorld();
    const fixture = await open();
    await type(fixture, PRONUNCIATION, 'a-li');
    await type(fixture, TERM, 'ALICE');
    expect(find(fixture, DUPLICATE)).not.toBeNull();

    await press(fixture, CASE);

    expect(find(fixture, DUPLICATE)).toBeNull();
    expect(isDisabled(fixture, SUBMIT)).toBe(false);
  });

  it('does not warn about a term that is only scoped to one voice', async () => {
    createWorld();
    const fixture = await open();
    await type(fixture, PRONUNCIATION, 'bo');

    await type(fixture, TERM, 'Bob');

    expect(find(fixture, DUPLICATE)).toBeNull();
    expect(isDisabled(fixture, SUBMIT)).toBe(false);
  });
});
