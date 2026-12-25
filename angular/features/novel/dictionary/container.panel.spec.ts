import { ComponentFixture } from '@angular/core/testing';
import { DictChange, DictDraft, DictTerm } from '@services/models/novel.models';
import { describe, expect, it } from 'vitest';

import { all, eventually, find, press, type } from '../../../testing/dom';
import { FakeIpc } from '../../../testing/fake-ipc';
import { CHAPTER, mountNovelPanel, NOVEL, NOVEL_ID } from '../../../testing/novel-fixtures';
import { replyNovelWorkspace } from '../../../testing/novel-fixtures';
import { lastToast } from '../../../testing/toasts';
import { createTestWorld, TestWorld } from '../../../testing/world';
import { NovelDictionaryPanel } from './container.panel';

interface World extends TestWorld {
  book: DictionaryBook;
}

type Fixture = ComponentFixture<NovelDictionaryPanel>;

const TARGET = 'VI';

function createWorld(): World {
  const book = new DictionaryBook();
  const ipc = replyNovelWorkspace(new FakeIpc(), [NOVEL], [CHAPTER])
    .on('novel_translation_dict_add', book.add.bind(book))
    .on('novel_translation_dict_terms', book.read.bind(book))
    .reply('novel_translation_dict_counts', {});
  return { ...createTestWorld(ipc), book };
}

function openPanel(): Promise<Fixture> {
  return mountNovelPanel(NovelDictionaryPanel, 'novel-dictionary-table');
}

async function addEntry(fixture: Fixture, src: string, dst: string): Promise<void> {
  await press(fixture, 'novel-dictionary-new');
  await type(fixture, 'novel-dictionary-draft-src', src);
  await type(fixture, 'novel-dictionary-draft-dst', dst);
  await press(fixture, 'novel-dictionary-add');
}

function dictRows(fixture: Fixture): string[] {
  return all(fixture, 'novel-dictionary-row').map(rowText);
}

function rowText(row: HTMLElement): string {
  return (row.textContent ?? '').replace(/\s+/g, ' ').trim();
}

describe('NovelDictionaryPanel', () => {
  it('adds a dictionary entry', async () => {
    const world = createWorld();
    const fixture = await openPanel();

    await addEntry(fixture, '林', 'Lam');
    await eventually(fixture, () => expect(find(fixture, 'novel-dictionary-draft-src')).toBeNull());

    expect(world.ipc.lastArgs('novel_translation_dict_add')).toEqual({
      novelId: NOVEL_ID,
      target: TARGET,
      input: { src: '林', dst: 'Lam', type: 'term', note: '' },
    });
    expect(dictRows(fixture)).toHaveLength(1);
    expect(dictRows(fixture)[0]).toContain('林');
    expect(dictRows(fixture)[0]).toContain('Lam');
    expect(lastToast(world.toasts)).toEqual(
      expect.objectContaining({
        tone: 'success',
        message: world.language.translate('novel.dictionary.added'),
      }),
    );
  });

  it('warns when a new entry flags passages', async () => {
    const world = createWorld();
    world.book.flagged = 2;
    const fixture = await openPanel();

    await addEntry(fixture, '林', 'Lam');
    await eventually(fixture, () => expect(world.toasts.items()).toHaveLength(1));

    expect(lastToast(world.toasts)).toEqual(
      expect.objectContaining({
        tone: 'warning',
        message: world.language.translate('novel.dictionary.addedFlagged', { count: 2 }),
      }),
    );
  });

  it.each([
    ['', 'Lam'],
    ['  ', '  '],
  ])('sends nothing for source %j and translation %j', async (src, dst) => {
    const world = createWorld();
    const fixture = await openPanel();

    await addEntry(fixture, src, dst);

    expect(world.ipc.called('novel_translation_dict_add')).toBe(0);
    expect(lastToast(world.toasts)).toEqual(
      expect.objectContaining({
        tone: 'warning',
        message: world.language.translate('novel.dictionary.required'),
      }),
    );
    expect(find(fixture, 'novel-dictionary-draft-src')).not.toBeNull();
  });

  it('reports a duplicate dictionary entry', async () => {
    const world = createWorld();
    world.ipc.fail('novel_translation_dict_add', { code: 'dictionary_duplicate', detail: 'dup' });
    const fixture = await openPanel();

    await addEntry(fixture, '林', 'Lam');
    await eventually(fixture, () => expect(world.toasts.items()).toHaveLength(1));

    expect(lastToast(world.toasts)).toEqual(
      expect.objectContaining({
        tone: 'warning',
        message: world.language.translate('novel.error.dictionaryDuplicate'),
      }),
    );
    expect(world.book.terms).toHaveLength(0);
    expect(find(fixture, 'novel-dictionary-draft-src')).not.toBeNull();
  });
});

class DictionaryBook {
  flagged = 0;
  terms: DictTerm[] = [];

  add(args: Record<string, unknown> | undefined): DictChange {
    const { src, dst, type, note } = args?.['input'] as DictDraft;
    const id = this.terms.length + 1;
    this.terms.push({
      src,
      type,
      note,
      excluded: false,
      translations: { [TARGET]: { id, dst } },
    });
    return { entry: { id, src, dst, type, note }, flagged: this.flagged };
  }

  read(): DictTerm[] {
    return structuredClone(this.terms);
  }
}
