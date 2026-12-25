import { ChapterRow, ChapterTranslation, DictDraft } from '@services/models/novel.models';
import { DictEntry, DictEntryType } from '@services/models/novel.models';
import { NovelTranslation, TranslationWarning } from '@services/models/novel.models';
import { WarningKind } from '@services/models/novel.models';
import { LanguageKey, LanguageParams } from '@shared/language/language.models';
import { countWords } from '@shared/utils/words';

import { TranslationStatus } from './novel.models';
import { ChapterFilter, DictRow, DictSortKey } from './novel.translation.models';
import { PassageState, TranslateRequest } from './novel.translation.models';
import { TranslateSummary, TranslationStep, TranslationView } from './novel.translation.models';
import { WarningFilter } from './novel.translation.models';

export const TRANSLATION_STEPS: TranslationStep[] = ['dict', 'guide', 'trans', 'result', 'warn'];
export const STEP_ICONS: Record<TranslationStep, string> = {
  dict: 'book',
  guide: 'pen',
  trans: 'lang',
  result: 'frames',
  warn: 'alert',
};

export const STEP_LABEL_KEYS: Record<TranslationStep, LanguageKey> = {
  dict: 'novel.translation.step.dict',
  guide: 'novel.translation.step.guide',
  trans: 'novel.translation.step.trans',
  result: 'novel.translation.step.result',
  warn: 'novel.translation.step.warn',
};

export const STEP_HINT_KEYS: Record<TranslationStep, LanguageKey> = {
  dict: 'novel.translation.hint.dict',
  guide: 'novel.translation.hint.guide',
  trans: 'novel.translation.hint.trans',
  result: 'novel.translation.hint.result',
  warn: 'novel.translation.hint.warn',
};

export const DICT_TYPES: DictEntryType[] = ['name', 'place', 'org', 'title', 'term'];

export const DICT_TYPE_KEYS: Record<DictEntryType, LanguageKey> = {
  name: 'novel.translation.dict.type.name',
  place: 'novel.translation.dict.type.place',
  org: 'novel.translation.dict.type.org',
  title: 'novel.translation.dict.type.title',
  term: 'novel.translation.dict.type.term',
};

export const CHAPTER_FILTERS: ChapterFilter[] = ['all', 'none', 'done'];

export const CHAPTER_FILTER_KEYS: Record<ChapterFilter, LanguageKey> = {
  all: 'common.allStatuses',
  none: 'novel.translation.status.none',
  done: 'novel.translation.status.done',
};

export const WARNING_FILTERS: WarningFilter[] = ['all', 'source', 'dict', 'note'];

export const WARNING_FILTER_KEYS: Record<WarningFilter, LanguageKey> = {
  all: 'common.all',
  source: 'novel.translation.warn.filter.source',
  dict: 'novel.translation.warn.kind.dict',
  note: 'common.note',
};

export const WARNING_KIND_KEYS: Record<WarningKind, LanguageKey> = {
  source: 'novel.knowledge.rule.source_stale',
  dict: 'novel.translation.warn.kind.dict',
  note: 'common.note',
};

export const WARNING_KIND_BADGES: Record<WarningKind, string> = {
  source: 'badge-warning',
  dict: 'badge-info',
  note: 'badge-primary',
};

export const STATUS_KEYS: Record<TranslationStatus, LanguageKey> = {
  none: 'novel.translation.status.none',
  done: 'novel.translation.status.done',
  queued: 'novel.translation.status.queued',
  running: 'novel.translation.status.running',
};

export const STATUS_BADGES: Record<TranslationStatus, string> = {
  none: '',
  done: 'badge-success',
  queued: 'badge-info',
  running: 'badge-running',
};

export const EMPTY_VIEW: TranslationView = {
  step: 'dict',
  target: null,
  seq: 1,
  focus: null,
  newEntry: false,
};

export function compareDictRows(
  key: DictSortKey,
  typeLabel: (type: DictEntryType) => string,
  left: DictRow,
  right: DictRow,
): number {
  if (key === 'count') {
    return (left.count ?? 0) - (right.count ?? 0);
  }
  if (key === 'type') {
    return typeLabel(left.type).localeCompare(typeLabel(right.type));
  }
  return left[key].localeCompare(right[key]);
}

export function toDictRow(counts: Record<number, number>, entry: DictEntry): DictRow {
  return { ...entry, count: counts[entry.id] ?? null };
}

export function emptyDraft(): DictDraft {
  return { src: '', dst: '', type: 'term', note: '' };
}

export function stepIndex(step: TranslationStep): number {
  return TRANSLATION_STEPS.indexOf(step);
}

export function warningsOfPassage(
  warnings: TranslationWarning[],
  chapterId: string,
  n: number,
): TranslationWarning[] {
  const out: TranslationWarning[] = [];
  for (const warning of warnings) {
    if (warning.chapterId === chapterId && warning.n === n) {
      out.push(warning);
    }
  }
  return out;
}

export function passageState(
  warnings: TranslationWarning[],
  chapterId: string,
  n: number,
): PassageState {
  return warningsOfPassage(warnings, chapterId, n).length > 0 ? 'review' : 'ok';
}

export function reviewCountOf(warnings: TranslationWarning[], chapterId: string): number {
  const passages = new Set<number>();
  for (const warning of warnings) {
    if (warning.chapterId === chapterId) {
      passages.add(warning.n);
    }
  }
  return passages.size;
}

export function reviewCount(warnings: TranslationWarning[]): number {
  const passages = new Set<string>();
  for (const warning of warnings) {
    passages.add(`${warning.chapterId}:${warning.n}`);
  }
  return passages.size;
}

export function chapterStatus(
  translation: NovelTranslation,
  chapterId: string,
  running: string[],
  queued: string[],
): TranslationStatus {
  if (running.includes(chapterId)) {
    return 'running';
  }
  if (queued.includes(chapterId)) {
    return 'queued';
  }
  if (!translation.chapters[chapterId]) {
    return 'none';
  }
  return 'done';
}

export function matchesWarningFilter(kind: WarningKind, filter: WarningFilter): boolean {
  return filter === 'all' || kind === filter;
}

export function filterWarnings(
  list: TranslationWarning[],
  filter: WarningFilter,
): TranslationWarning[] {
  const out: TranslationWarning[] = [];
  for (const warning of list) {
    if (matchesWarningFilter(warning.kind, filter)) {
      out.push(warning);
    }
  }
  return out;
}

export function matchesDict(entry: DictEntry, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return true;
  }
  return `${entry.src} ${entry.dst} ${entry.note}`.toLowerCase().includes(needle);
}

export function filterDict(list: DictEntry[], query: string): DictEntry[] {
  const out: DictEntry[] = [];
  for (const entry of list) {
    if (matchesDict(entry, query)) {
      out.push(entry);
    }
  }
  return out;
}

export function matchesChapterFilter(status: TranslationStatus, filter: ChapterFilter): boolean {
  return filter === 'all' || status === filter;
}

export function planTranslation(
  chapters: ChapterRow[],
  translated: Record<string, ChapterTranslation>,
  busy: string[],
  request: TranslateRequest,
): TranslateSummary {
  const inRange =
    request.mode === 'range'
      ? chapters.filter((row) => row.seq >= request.from && row.seq <= request.to)
      : chapters;
  const overwrite = request.mode !== 'missing' && request.overwrite;
  const wanted = overwrite ? inRange : inRange.filter((row) => translated[row.id] === undefined);
  const noSource = wanted.filter((row) => row.wordCount <= 0);
  const waiting = wanted.filter((row) => row.wordCount > 0 && busy.includes(row.id));
  const run = wanted.filter((row) => row.wordCount > 0 && !busy.includes(row.id));
  return {
    run: run.map((row) => row.seq),
    runIds: run.map((row) => row.id),
    keep: inRange.filter((row) => !wanted.includes(row)).map((row) => row.seq),
    overwrite: run.filter((row) => translated[row.id] !== undefined).map((row) => row.seq),
    noSource: noSource.map((row) => row.seq),
    busy: waiting.map((row) => row.seq),
    missing: chapters.filter((row) => translated[row.id] === undefined).map((row) => row.seq),
  };
}

export function warningReason(
  warning: TranslationWarning,
  translation: NovelTranslation,
): { key: LanguageKey; params: LanguageParams } {
  if (warning.kind === 'source') {
    return { key: 'novel.translation.warn.reason.source', params: {} };
  }
  if (warning.kind === 'note') {
    const note = translation.chapters[warning.chapterId]?.passages[warning.n]?.note ?? '';
    return { key: 'novel.translation.warn.reason.note', params: { note } };
  }
  const entry = translation.dict.find((item) => item.id === warning.entryId);
  return {
    key: 'novel.translation.warn.reason.dict',
    params: { src: entry?.src ?? '', dst: entry?.dst ?? '' },
  };
}

export function passageTexts(chapter: ChapterTranslation | null): string[] {
  if (chapter === null) {
    return [];
  }
  return Object.keys(chapter.passages)
    .map(Number)
    .sort((left, right) => left - right)
    .map((n) => chapter.passages[n].text);
}

export function translationWords(chapter: ChapterTranslation | null | undefined): number {
  return passageTexts(chapter ?? null).reduce((sum, text) => sum + countWords(text), 0);
}
