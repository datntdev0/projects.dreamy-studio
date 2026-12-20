import { ChapterMatch, ChapterRow, ChapterTranslation } from '@services/models/novel.models';
import { NovelTranslation, SearchHit } from '@services/models/novel.models';
import { LanguageKey, LanguageParams } from '@shared/language/language.models';
import { ToastTone } from '@shared/toast/toast.models';

import { ReaderLang, ReplaceOutcome, ReplacePlan, ReplaceSpec } from './novel.models';
import { SearchSnippet, SearchState, VersionMatch } from './novel.models';
import { passageTexts } from './novel.translation.rules';

export const MAX_SEARCH_HITS = 500;

const SNIPPET_RADIUS = 48;

const ELLIPSIS = '…';

export const EMPTY_SEARCH: SearchState = {
  query: '',
  replacement: '',
  replacing: false,
  filter: 'all',
  loading: false,
  error: null,
  results: [],
};

export const NO_REPLACEMENT: ReplaceOutcome = { replaced: 0, skipped: 0 };

const PATTERN_SYNTAX = /[\\^$.*+?()[\]{}|/]/g;

export function matchCount(chapter: ChapterMatch): number {
  return chapter.hits.length + (chapter.titleMatch ? 1 : 0);
}

export function versionMatch(version: ReaderLang, chapters: ChapterMatch[]): VersionMatch {
  return { version, chapters, count: chapters.reduce((sum, row) => sum + matchCount(row), 0) };
}

export function totalMatches(results: VersionMatch[]): number {
  return results.reduce((sum, row) => sum + row.count, 0);
}

function matchPassages(chapter: ChapterTranslation, needle: string, budget: number): SearchHit[] {
  const hits: SearchHit[] = [];
  const texts = passageTexts(chapter);
  for (let index = 0; index < texts.length && hits.length < budget; index += 1) {
    if (texts[index].toLowerCase().includes(needle)) {
      hits.push({ n: index + 1, text: texts[index] });
    }
  }
  return hits;
}

function matchTranslatedChapter(
  row: ChapterRow,
  chapter: ChapterTranslation,
  needle: string,
  budget: number,
): ChapterMatch | null {
  const title = chapter.title || row.title;
  const titleMatch = title.toLowerCase().includes(needle);
  const hits = matchPassages(chapter, needle, budget);
  if (!titleMatch && hits.length === 0) {
    return null;
  }
  return { chapterId: row.id, seq: row.seq, title, titleMatch, hits };
}

export function matchTranslation(
  rows: ChapterRow[],
  translation: NovelTranslation,
  query: string,
): ChapterMatch[] {
  const needle = query.trim().toLowerCase();
  const out: ChapterMatch[] = [];
  let budget = MAX_SEARCH_HITS;
  for (const row of rows) {
    const chapter = translation.chapters[row.id];
    const found =
      chapter && needle && budget > 0 ? matchTranslatedChapter(row, chapter, needle, budget) : null;
    if (found) {
      budget -= found.hits.length;
      out.push(found);
    }
  }
  return out;
}

export function replaceMatches(text: string, spec: ReplaceSpec): string {
  const needle = spec.query.trim();
  if (!needle) {
    return text;
  }
  const pattern = new RegExp(needle.replace(PATTERN_SYNTAX, '\\$&'), 'giu');
  const next = text.split(pattern).join(spec.replacement).trim();
  return next || text;
}

function replacePassages(hits: SearchHit[], texts: string[], spec: ReplaceSpec): SearchHit[] {
  const out: SearchHit[] = [];
  for (const hit of hits) {
    const text = replaceMatches(hit.text, spec);
    if (texts[hit.n - 1] === hit.text && text !== hit.text) {
      out.push({ n: hit.n, text });
    }
  }
  return out;
}

function replaceTitle(match: ChapterMatch, title: string, spec: ReplaceSpec): string | null {
  const next = replaceMatches(title, spec);
  return match.titleMatch && title === match.title && next !== title ? next : null;
}

export function planReplacement(
  match: ChapterMatch,
  ownTitle: string | null,
  texts: string[],
  spec: ReplaceSpec,
): ReplacePlan {
  const wanted = matchCount({ ...match, titleMatch: match.titleMatch && ownTitle !== null });
  const title = ownTitle === null ? null : replaceTitle(match, ownTitle, spec);
  const passages = replacePassages(match.hits, texts, spec);
  const replaced = passages.length + (title === null ? 0 : 1);
  return { title, passages, outcome: { replaced, skipped: wanted - replaced } };
}

export function withPassages(texts: string[], passages: SearchHit[]): string[] {
  const out = [...texts];
  for (const passage of passages) {
    out[passage.n - 1] = passage.text;
  }
  return out;
}

export function addOutcome(left: ReplaceOutcome, right: ReplaceOutcome): ReplaceOutcome {
  return { replaced: left.replaced + right.replaced, skipped: left.skipped + right.skipped };
}

export function replaceMessage(outcome: ReplaceOutcome): {
  key: LanguageKey;
  params: LanguageParams;
  tone: ToastTone;
} {
  const params = { count: outcome.replaced, skipped: outcome.skipped };
  if (outcome.replaced === 0) {
    return { key: 'novel.search.replace.none', params, tone: 'warning' };
  }
  return outcome.skipped > 0
    ? { key: 'novel.search.replace.partial', params, tone: 'warning' }
    : { key: 'novel.search.replace.done', params, tone: 'success' };
}

export function searchSnippet(text: string, query: string): SearchSnippet {
  const needle = query.trim().toLowerCase();
  const at = needle ? text.toLowerCase().indexOf(needle) : -1;
  if (at < 0) {
    return { before: '', match: '', after: text };
  }
  const end = at + needle.length;
  const start = Math.max(0, at - SNIPPET_RADIUS);
  const stop = Math.min(text.length, end + SNIPPET_RADIUS);
  return {
    before: (start > 0 ? ELLIPSIS : '') + text.slice(start, at),
    match: text.slice(at, end),
    after: text.slice(end, stop) + (stop < text.length ? ELLIPSIS : ''),
  };
}
