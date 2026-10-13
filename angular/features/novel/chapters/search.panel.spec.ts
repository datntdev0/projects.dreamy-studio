import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ChapterMatch } from '@services/models/novel.models';
import { LanguageService } from '@shared/language/language.service';
import { describe, expect, it } from 'vitest';

import { all, eventually, find, flush, press, text, type } from '../../../testing/dom';
import { FakeIpc, provideFakeIpc } from '../../../testing/fake-ipc';
import { CHAPTER, CHAPTER_CONTENT, CHAPTER_ID } from '../../../testing/novel-fixtures';
import { CHAPTER_TITLE } from '../../../testing/novel-fixtures';
import { EN_CHAPTER_CONTENT, VI_CHAPTER_CONTENT } from '../../../testing/novel-fixtures';
import { enterWorkspace, NOVEL, NOVEL_ID } from '../../../testing/novel-fixtures';
import { replyNovelWorkspace } from '../../../testing/novel-fixtures';
import { NovelChaptersService } from '../novel.chapters.service';
import { NovelService } from '../novel.service';
import { NovelSearchPanel } from './search.panel';

interface World {
  ipc: FakeIpc;
  language: LanguageService;
}

const ORIGINAL_QUERY = '内容';
const ENGLISH_QUERY = 'content';
const VIETNAMESE_QUERY = 'nội dung';
const SHARED_QUERY = '1';

const SOURCE_MATCH: ChapterMatch = {
  chapterId: CHAPTER_ID,
  seq: 1,
  title: CHAPTER_TITLE,
  titleMatch: false,
  hits: [{ n: 1, text: CHAPTER_CONTENT }],
};

function searchOriginal(args: Record<string, unknown> | undefined): ChapterMatch[] {
  return CHAPTER_CONTENT.includes(String(args?.['query'])) ? [SOURCE_MATCH] : [];
}

function createWorld(): World {
  const ipc = replyNovelWorkspace(new FakeIpc(), [NOVEL], [CHAPTER]).on(
    'novel_search',
    searchOriginal,
  );
  TestBed.configureTestingModule({ providers: [provideFakeIpc(ipc)] });
  const language = TestBed.inject(LanguageService);
  language.setLanguage('en');
  return { ipc, language };
}

async function openSearch(): Promise<ComponentFixture<NovelSearchPanel>> {
  const fixture = TestBed.createComponent(NovelSearchPanel);
  fixture.componentRef.setInput('novelId', NOVEL_ID);
  await flush(fixture);
  await enterWorkspace();
  await TestBed.inject(NovelService).loadChapters(NOVEL_ID);
  await flush(fixture);
  return fixture;
}

async function searchFor(
  fixture: ComponentFixture<NovelSearchPanel>,
  query: string,
): Promise<void> {
  await type(fixture, 'novel-search-input', query);
  await eventually(fixture, () => expect(find(fixture, 'novel-search-summary')).not.toBeNull());
}

function versions(fixture: ComponentFixture<NovelSearchPanel>): (string | undefined)[] {
  return all(fixture, 'novel-search-version').map((version) => version.dataset['version']);
}

function hitIn(fixture: ComponentFixture<NovelSearchPanel>, version: string): HTMLElement | null {
  const group = all(fixture, 'novel-search-version').find(
    (element) => element.dataset['version'] === version,
  );
  return group?.querySelector<HTMLElement>('[data-testid="novel-search-hit"]') ?? null;
}

describe('NovelSearchPanel', () => {
  it('asks for a query before searching', async () => {
    const world = createWorld();
    const fixture = await openSearch();

    expect(find(fixture, 'novel-search-hint')).not.toBeNull();
    expect(world.ipc.called('novel_search')).toBe(0);
  });

  it('finds the Chinese text in the original', async () => {
    const world = createWorld();
    const fixture = await openSearch();

    await searchFor(fixture, ORIGINAL_QUERY);

    expect(world.ipc.lastArgs('novel_search')).toEqual({
      novelId: NOVEL_ID,
      query: ORIGINAL_QUERY,
    });
    expect(versions(fixture)).toEqual(['src']);
    expect(hitIn(fixture, 'src')?.textContent).toContain(CHAPTER_CONTENT);
    expect(text(fixture, 'novel-search-summary')).toBe(
      world.language.translate('novel.search.summary', { count: 1, chapters: 1 }),
    );
  });

  it('finds the English text in the English translation', async () => {
    const world = createWorld();
    const fixture = await openSearch();

    await searchFor(fixture, ENGLISH_QUERY);

    expect(versions(fixture)).toEqual(['EN']);
    expect(hitIn(fixture, 'EN')?.textContent).toContain(EN_CHAPTER_CONTENT);
    expect(text(fixture, 'novel-search-summary')).toBe(
      world.language.translate('novel.search.summary', { count: 1, chapters: 1 }),
    );
  });

  it('finds the Vietnamese text in the Vietnamese translation', async () => {
    const world = createWorld();
    const fixture = await openSearch();

    await searchFor(fixture, VIETNAMESE_QUERY);

    expect(versions(fixture)).toEqual(['VI']);
    expect(hitIn(fixture, 'VI')?.textContent).toContain(VI_CHAPTER_CONTENT);
    expect(text(fixture, 'novel-search-summary')).toBe(
      world.language.translate('novel.search.summary', { count: 1, chapters: 1 }),
    );
  });

  it('says so when nothing matches', async () => {
    createWorld();
    const fixture = await openSearch();

    await type(fixture, 'novel-search-input', 'missing words');
    await eventually(fixture, () => expect(find(fixture, 'novel-search-empty')).not.toBeNull());

    expect(find(fixture, 'novel-search-summary')).toBeNull();
  });

  it('narrows the results to one version', async () => {
    createWorld();
    const fixture = await openSearch();
    await searchFor(fixture, SHARED_QUERY);
    expect(versions(fixture)).toEqual(['VI', 'EN']);

    await press(fixture, 'novel-search-filter-VI');

    expect(versions(fixture)).toEqual(['VI']);
  });

  it('opens the original chapter at the matched paragraph', async () => {
    const world = createWorld();
    const fixture = await openSearch();
    await searchFor(fixture, ORIGINAL_QUERY);

    hitIn(fixture, 'src')?.click();
    await flush(fixture);

    const reader = TestBed.inject(NovelChaptersService);
    expect(reader.screenOf(NOVEL_ID)).toBe('reading');
    expect(reader.seq()).toBe(1);
    expect(reader.focus()).toBe(1);
    expect(reader.viewOf(NOVEL_ID).lang).toBe('src');
    expect(world.ipc.lastArgs('novel_chapter_read')).toEqual({
      novelId: NOVEL_ID,
      chapterId: CHAPTER_ID,
    });
  });

  it('opens the English translation when the match is there', async () => {
    createWorld();
    const fixture = await openSearch();
    await searchFor(fixture, ENGLISH_QUERY);

    hitIn(fixture, 'EN')?.click();
    await flush(fixture);

    const reader = TestBed.inject(NovelChaptersService);
    expect(reader.viewOf(NOVEL_ID).lang).toBe('EN');
    expect(reader.screenOf(NOVEL_ID)).toBe('reading');
  });

  it('opens the Vietnamese translation when the match is there', async () => {
    createWorld();
    const fixture = await openSearch();
    await searchFor(fixture, VIETNAMESE_QUERY);

    hitIn(fixture, 'VI')?.click();
    await flush(fixture);

    const reader = TestBed.inject(NovelChaptersService);
    expect(reader.viewOf(NOVEL_ID).lang).toBe('VI');
    expect(reader.screenOf(NOVEL_ID)).toBe('reading');
  });

  it('clears the search back to the hint', async () => {
    createWorld();
    const fixture = await openSearch();
    await searchFor(fixture, ORIGINAL_QUERY);

    await press(fixture, 'novel-search-clear');

    expect(find(fixture, 'novel-search-hint')).not.toBeNull();
    expect(find(fixture, 'novel-search-summary')).toBeNull();
  });

  it('shows the error when the search fails', async () => {
    const world = createWorld();
    world.ipc.fail('novel_search', { code: 'io', detail: 'index unreadable' });
    const fixture = await openSearch();

    await type(fixture, 'novel-search-input', ORIGINAL_QUERY);
    await eventually(fixture, () => expect(find(fixture, 'novel-search-error')).not.toBeNull());

    expect(text(fixture, 'novel-search-error')).toBe(
      world.language.translate('common.errorGeneric', { detail: 'index unreadable' }),
    );
  });
});
