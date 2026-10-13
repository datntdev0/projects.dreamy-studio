import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ChapterRow } from '@services/models/novel.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { describe, expect, it } from 'vitest';

import { all, eventually, find, flush, press } from '../../../testing/dom';
import { FakeIpc, provideFakeIpc } from '../../../testing/fake-ipc';
import { CHAPTER, CHAPTER_ID, CHAPTER_TITLE } from '../../../testing/novel-fixtures';
import { EN_CHAPTER_TITLE, VI_CHAPTER_TITLE } from '../../../testing/novel-fixtures';
import { enterWorkspace, NOVEL, NOVEL_ID } from '../../../testing/novel-fixtures';
import { replyNovelWorkspace } from '../../../testing/novel-fixtures';
import { supportPopovers } from '../../../testing/popover';
import { NovelChaptersService } from '../novel.chapters.service';
import { NovelChapters } from './chapters.component';

interface World {
  ipc: FakeIpc;
  language: LanguageService;
  toasts: ToastService;
}

const ADDED_CHAPTER_ID = 'c0ffee00000000000000000000000002';

function addedChapter(args: Record<string, unknown> | undefined): ChapterRow {
  const afterSeq = Number(args?.['afterSeq'] ?? 0);
  return { ...CHAPTER, id: ADDED_CHAPTER_ID, seq: afterSeq + 1, title: String(args?.['title']) };
}

function createWorld(chapters: ChapterRow[]): World {
  supportPopovers();
  const novel = { ...NOVEL, chapterCount: chapters.length };
  const ipc = replyNovelWorkspace(new FakeIpc(), [novel], chapters).on(
    'novel_chapter_add',
    addedChapter,
  );
  TestBed.configureTestingModule({ providers: [provideFakeIpc(ipc)] });
  const language = TestBed.inject(LanguageService);
  language.setLanguage('en');
  return { ipc, language, toasts: TestBed.inject(ToastService) };
}

async function openChapters(): Promise<ComponentFixture<NovelChapters>> {
  const fixture = TestBed.createComponent(NovelChapters);
  fixture.componentRef.setInput('novelId', NOVEL_ID);
  await flush(fixture);
  await enterWorkspace();
  await TestBed.inject(NovelChaptersService).openNovel(NOVEL_ID);
  await eventually(fixture, () => expect(find(fixture, 'novel-chapters')).not.toBeNull());
  return fixture;
}

function titles(fixture: ComponentFixture<NovelChapters>): (string | null)[] {
  return all(fixture, 'novel-chapter-title').map((title) => title.textContent?.trim() ?? null);
}

describe('NovelChapters', () => {
  it('lists the chapters of the opened novel', async () => {
    createWorld([CHAPTER]);
    const fixture = await openChapters();

    expect(titles(fixture)).toEqual([CHAPTER_TITLE]);
    expect(find(fixture, 'novel-chapters-empty')).toBeNull();
  });

  it.each([
    ['EN', EN_CHAPTER_TITLE],
    ['VI', VI_CHAPTER_TITLE],
  ] as const)('lists the %s chapter titles in a translated view', async (lang, title) => {
    createWorld([CHAPTER]);
    const fixture = await openChapters();

    TestBed.inject(NovelChaptersService).setLang(NOVEL_ID, lang);
    await eventually(fixture, () => expect(titles(fixture)).toEqual([title]));
  });

  it('adds the first chapter to an empty novel', async () => {
    const world = createWorld([]);
    const fixture = await openChapters();
    expect(find(fixture, 'novel-chapters-empty')).not.toBeNull();

    await press(fixture, 'novel-chapters-empty-add');
    await eventually(fixture, () => expect(titles(fixture)).toHaveLength(1));

    expect(world.ipc.lastArgs('novel_chapter_add')).toEqual({
      novelId: NOVEL_ID,
      title: 'Chapter 1',
      afterSeq: null,
    });
    expect(titles(fixture)).toEqual(['Chapter 1']);
    expect(world.toasts.items().map((toast) => toast.message)).toEqual([
      world.language.translate('novel.toast.chapterAdded', { n: 1, title: 'Chapter 1' }),
    ]);
  });

  it('adds a chapter after the chosen one from its row menu', async () => {
    const world = createWorld([CHAPTER]);
    const fixture = await openChapters();

    await press(fixture, 'datatable-row-menu');
    const add = all(fixture, 'datatable-menu-item').find(
      (item) => item.dataset['action'] === 'add',
    );
    add?.click();
    await eventually(fixture, () => expect(titles(fixture)).toHaveLength(2));

    expect(world.ipc.lastArgs('novel_chapter_add')).toEqual({
      novelId: NOVEL_ID,
      title: 'Chapter 2',
      afterSeq: 1,
    });
    expect(titles(fixture)).toEqual([CHAPTER_TITLE, 'Chapter 2']);
  });

  it('reports why a chapter could not be added', async () => {
    const world = createWorld([]);
    world.ipc.fail('novel_chapter_add', { code: 'io', detail: 'disk is full' });
    const fixture = await openChapters();

    await press(fixture, 'novel-chapters-empty-add');
    await eventually(fixture, () => expect(world.toasts.items()).toHaveLength(1));

    expect(world.toasts.items()[0]).toMatchObject({
      tone: 'danger',
      message: world.language.translate('common.errorGeneric', { detail: 'disk is full' }),
    });
    expect(find(fixture, 'novel-chapters-empty')).not.toBeNull();
  });

  it('opens a chapter for reading when its row is clicked', async () => {
    const world = createWorld([CHAPTER]);
    const fixture = await openChapters();

    find(fixture, 'novel-chapter-row')?.click();
    await flush(fixture);

    const reader = TestBed.inject(NovelChaptersService);
    expect(reader.screenOf(NOVEL_ID)).toBe('reading');
    expect(world.ipc.lastArgs('novel_chapter_read')).toEqual({
      novelId: NOVEL_ID,
      chapterId: CHAPTER_ID,
    });
  });
});
