import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ChapterRow, ParagraphRow } from '@services/models/novel.models';
import { LanguageService } from '@shared/language/language.service';
import { describe, expect, it } from 'vitest';

import { all, eventually, find, flush, pick, press, text } from '../../../testing/dom';
import { FakeIpc, provideFakeIpc } from '../../../testing/fake-ipc';
import { CHAPTER, CHAPTER_CONTENT, CHAPTER_ID } from '../../../testing/novel-fixtures';
import { CHAPTER_TITLE } from '../../../testing/novel-fixtures';
import { EN_CHAPTER_CONTENT, EN_CHAPTER_TITLE } from '../../../testing/novel-fixtures';
import { EN_TRANSLATION } from '../../../testing/novel-fixtures';
import { enterWorkspace, NO_TRANSLATION, NOVEL, NOVEL_ID } from '../../../testing/novel-fixtures';
import { PARAGRAPH, replyNovelWorkspace } from '../../../testing/novel-fixtures';
import { VI_CHAPTER_CONTENT, VI_CHAPTER_TITLE } from '../../../testing/novel-fixtures';
import { supportPopovers } from '../../../testing/popover';
import { NovelContainerPanel } from './container.panel';

interface World {
  book: ChapterBook;
  ipc: FakeIpc;
  language: LanguageService;
}

const EDITED_CONTENT = '这是第一章的内容，已修改';

class ChapterBook {
  content = CHAPTER_CONTENT;

  read(): ParagraphRow[] {
    return [{ ...PARAGRAPH, text: this.content }];
  }

  write(args: Record<string, unknown> | undefined): ChapterRow {
    this.content = String(args?.['text']);
    return { ...CHAPTER, updatedAt: '2026-12-02T10:00:00Z' };
  }
}

function translationWithoutVietnamese(args: Record<string, unknown> | undefined): unknown {
  return args?.['target'] === 'EN' ? EN_TRANSLATION : NO_TRANSLATION;
}

function createWorld(): World {
  supportPopovers();
  const book = new ChapterBook();
  const ipc = replyNovelWorkspace(new FakeIpc(), [NOVEL], [CHAPTER])
    .on('novel_chapter_read', book.read.bind(book))
    .on('novel_chapter_write', book.write.bind(book));
  TestBed.configureTestingModule({ providers: [provideFakeIpc(ipc)] });
  const language = TestBed.inject(LanguageService);
  language.setLanguage('en');
  return { book, ipc, language };
}

async function openReader(): Promise<ComponentFixture<NovelContainerPanel>> {
  const fixture = TestBed.createComponent(NovelContainerPanel);
  fixture.componentRef.setInput('novelId', NOVEL_ID);
  await flush(fixture);
  await enterWorkspace();
  await eventually(fixture, () => expect(find(fixture, 'novel-chapter-row')).not.toBeNull());
  find(fixture, 'novel-chapter-row')?.click();
  await eventually(fixture, () => expect(find(fixture, 'novel-reader-para')).not.toBeNull());
  return fixture;
}

async function readIn(fixture: ComponentFixture<unknown>, lang: string): Promise<void> {
  await pick(fixture, 'novel-toolbar-lang', lang);
  await eventually(fixture, () => expect(find(fixture, 'novel-reader-para-tr')).not.toBeNull());
}

async function editChapter(fixture: ComponentFixture<unknown>, content: string): Promise<void> {
  const body = find(fixture, 'novel-writer-body');
  const paragraph = document.createElement('p');
  paragraph.textContent = content;
  body?.replaceChildren(paragraph);
  body?.dispatchEvent(new Event('input', { bubbles: true }));
  body?.dispatchEvent(new Event('blur'));
  await flush(fixture);
}

describe('NovelReader', () => {
  it('reads the original chapter of the novel', async () => {
    const world = createWorld();
    const fixture = await openReader();

    expect(text(fixture, 'novel-reader-title')).toBe(CHAPTER_TITLE);
    expect(all(fixture, 'novel-reader-para').map((para) => para.textContent)).toEqual([
      expect.stringContaining(CHAPTER_CONTENT),
    ]);
    expect(all(fixture, 'novel-reader-para-tr')).toHaveLength(0);
    expect(world.ipc.lastArgs('novel_chapter_read')).toEqual({
      novelId: NOVEL_ID,
      chapterId: CHAPTER_ID,
    });
  });

  it('reads the English and the Vietnamese translation, then the original', async () => {
    const world = createWorld();
    const fixture = await openReader();

    await readIn(fixture, 'EN');
    expect(text(fixture, 'novel-reader-title')).toBe(EN_CHAPTER_TITLE);
    expect(text(fixture, 'novel-reader-para-tr')).toContain(EN_CHAPTER_CONTENT);
    expect(find(fixture, 'novel-reader-para')).toBeNull();
    expect(world.ipc.lastArgs('novel_translation_get')).toEqual({
      novelId: NOVEL_ID,
      target: 'EN',
    });

    await readIn(fixture, 'VI');
    expect(text(fixture, 'novel-reader-title')).toBe(VI_CHAPTER_TITLE);
    expect(text(fixture, 'novel-reader-para-tr')).toContain(VI_CHAPTER_CONTENT);
    expect(find(fixture, 'novel-reader-no-translation')).toBeNull();
    expect(world.ipc.argsOf('novel_translation_get')).toContainEqual({
      novelId: NOVEL_ID,
      target: 'VI',
    });

    await pick(fixture, 'novel-toolbar-lang', 'src');
    expect(text(fixture, 'novel-reader-title')).toBe(CHAPTER_TITLE);
    expect(text(fixture, 'novel-reader-para')).toContain(CHAPTER_CONTENT);
    expect(find(fixture, 'novel-reader-para-tr')).toBeNull();
  });

  it('tells the reader when a chapter has no translation yet', async () => {
    const world = createWorld();
    world.ipc.on('novel_translation_get', translationWithoutVietnamese);
    const fixture = await openReader();

    await pick(fixture, 'novel-toolbar-lang', 'VI');
    await eventually(fixture, () =>
      expect(find(fixture, 'novel-reader-no-translation')).not.toBeNull(),
    );

    expect(text(fixture, 'novel-reader-no-translation')).toBe(
      world.language.translate('novel.reader.noTranslation', { n: 1, lang: 'Vietnamese' }),
    );
    expect(text(fixture, 'novel-reader-title')).toBe(CHAPTER_TITLE);
  });

  it('shows the original beside a translation in parallel', async () => {
    createWorld();
    const fixture = await openReader();
    await readIn(fixture, 'VI');

    await press(fixture, 'novel-toolbar-layout-parallel');

    expect(all(fixture, 'novel-reader-pair')).toHaveLength(1);
    expect(text(fixture, 'novel-reader-pair')).toContain(CHAPTER_CONTENT);
    expect(text(fixture, 'novel-reader-pair')).toContain(VI_CHAPTER_CONTENT);
    expect(text(fixture, 'novel-reader-title-original')).toBe(CHAPTER_TITLE);
  });

  it('saves an edited chapter and reads it back', async () => {
    const world = createWorld();
    const fixture = await openReader();

    await press(fixture, 'novel-reader-mode-write');
    expect(text(fixture, 'novel-writer-para')).toBe(CHAPTER_CONTENT);
    await editChapter(fixture, EDITED_CONTENT);

    await eventually(fixture, () =>
      expect(find(fixture, 'novel-reader-write-state')?.dataset['state']).toBe('saved'),
    );
    expect(world.ipc.lastArgs('novel_chapter_write')).toEqual({
      novelId: NOVEL_ID,
      chapterId: CHAPTER_ID,
      text: EDITED_CONTENT,
    });

    await press(fixture, 'novel-reader-mode-read');

    expect(text(fixture, 'novel-reader-para')).toContain(EDITED_CONTENT);
    expect(world.book.content).toBe(EDITED_CONTENT);
  });
});
