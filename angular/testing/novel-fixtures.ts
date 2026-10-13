import { Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ChapterRow, NovelSummary, PackageSummary } from '@services/models/novel.models';
import { ParagraphRow, WireTranslation } from '@services/models/novel.models';
import { CurrentWorkspace } from '@services/models/workspace.models';
import { WorkspaceContextService } from '@services/workspace-context.service';
import { expect } from 'vitest';

import { eventually, find, flush } from './dom';
import { FakeIpc } from './fake-ipc';

export const CHAPTER_CONTENT = '这是第一章的内容';
export const CHAPTER_ID = 'c0ffee00000000000000000000000001';
export const CHAPTER_TITLE = '这是第一章';
export const EN_CHAPTER_CONTENT = 'this is chapter 1 content';
export const EN_CHAPTER_TITLE = 'This is chapter 1';
export const NOVEL_ID = 1;
export const NOVEL_NAME = 'This is the name of novel';
export const NOVEL_TITLE = '这是小说的名字';
export const PACKAGE_PATH = 'C:/packages/this-is-the-name-of-novel.dsnovel';
export const VI_CHAPTER_CONTENT = 'đây là nội dung chương 1';
export const VI_CHAPTER_TITLE = 'Đây là chương 1';

export const WORKSPACE: CurrentWorkspace = { name: 'novels', path: 'C:/workspaces/novels' };

export const CHAPTER: ChapterRow = {
  id: CHAPTER_ID,
  novelId: NOVEL_ID,
  seq: 1,
  title: CHAPTER_TITLE,
  wordCount: 8,
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-01T10:00:00Z',
};

export const NOVEL: NovelSummary = {
  id: NOVEL_ID,
  title: NOVEL_TITLE,
  name: NOVEL_NAME,
  author: '',
  lang: 'ZH',
  description: '',
  origin: 'imported',
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-01T10:00:00Z',
  chapterCount: 1,
  wordCount: 8,
  translated: {},
  analyzed: {},
  tags: [],
};

export const PACKAGE_SUMMARY: PackageSummary = {
  title: NOVEL_TITLE,
  name: NOVEL_NAME,
  author: '',
  lang: 'ZH',
  description: '',
  tags: [],
  chapterCount: 1,
  wordCount: 8,
  hasCover: false,
  cover: null,
};

export const PARAGRAPH: ParagraphRow = { n: 1, text: CHAPTER_CONTENT, hashcheck: 'hash-1' };

export const EN_TRANSLATION: WireTranslation = {
  guidelines: '',
  dict: [],
  chapters: {
    [CHAPTER_ID]: {
      title: EN_CHAPTER_TITLE,
      paragraphs: [{ n: 1, originalHashcheck: 'hash-1', text: EN_CHAPTER_CONTENT, note: '' }],
    },
  },
  warnings: [],
};

export const VI_TRANSLATION: WireTranslation = {
  guidelines: '',
  dict: [],
  chapters: {
    [CHAPTER_ID]: {
      title: VI_CHAPTER_TITLE,
      paragraphs: [{ n: 1, originalHashcheck: 'hash-1', text: VI_CHAPTER_CONTENT, note: '' }],
    },
  },
  warnings: [],
};

export const NO_TRANSLATION: WireTranslation = {
  guidelines: '',
  dict: [],
  chapters: {},
  warnings: [],
};

export async function enterWorkspace(): Promise<void> {
  await TestBed.inject(WorkspaceContextService).restore();
}

export async function mountNovelPanel<T>(
  panel: Type<T>,
  readyTestId: string,
  prepare?: () => void,
): Promise<ComponentFixture<T>> {
  await enterWorkspace();
  prepare?.();
  const fixture = TestBed.createComponent(panel);
  fixture.componentRef.setInput('novelId', NOVEL_ID);
  await flush(fixture);
  await eventually(fixture, () => expect(find(fixture, readyTestId)).not.toBeNull());
  return fixture;
}

export function replyNovelWorkspace(
  ipc: FakeIpc,
  novels: NovelSummary[],
  chapters: ChapterRow[],
): FakeIpc {
  return ipc
    .reply('workspace_current', WORKSPACE)
    .reply('novel_list', novels)
    .reply('novel_chapters', chapters)
    .reply('novel_chapter_read', [PARAGRAPH])
    .on('novel_translation_get', translationByTarget)
    .reply('novel_translation_warnings', []);
}

export function translationByTarget(args: Record<string, unknown> | undefined): WireTranslation {
  if (args?.['target'] === 'EN') {
    return EN_TRANSLATION;
  }
  return args?.['target'] === 'VI' ? VI_TRANSLATION : NO_TRANSLATION;
}
