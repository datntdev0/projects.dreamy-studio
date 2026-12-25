import { DictDraft, DictEntryType, DictTerm, TargetLang } from '@services/models/novel.models';
import { termDraft } from '@services/models/novel.models';
import { LanguageKey } from '@shared/language/language.models';

import { DictionaryView, DictRow, DictSortKey, DictTypeFilter } from './novel.dictionary.models';

export const DICT_TYPES: DictEntryType[] = ['name', 'place', 'org', 'title', 'term'];

export const DICT_TYPE_KEYS: Record<DictEntryType, LanguageKey> = {
  name: 'novel.dictionary.type.name',
  place: 'novel.dictionary.type.place',
  org: 'novel.dictionary.type.org',
  title: 'novel.dictionary.type.title',
  term: 'novel.dictionary.type.term',
};

export const DRAFT_KEY = '';

export const EMPTY_DICTIONARY_VIEW: DictionaryView = {
  target: null,
  selected: null,
  excluded: false,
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

export function emptyDraft(type: DictTypeFilter): DictDraft {
  return { src: '', dst: '', type: type === 'all' ? 'term' : type, note: '' };
}

export function matchesDict(query: string, type: DictTypeFilter, row: DictRow): boolean {
  const needle = query.trim().toLowerCase();
  const text = `${row.src} ${row.dst} ${row.note}`.toLowerCase();
  return (type === 'all' || row.type === type) && text.includes(needle);
}

export function toDictRow(
  counts: Record<string, number>,
  target: TargetLang,
  term: DictTerm,
): DictRow {
  return {
    key: term.src,
    ...termDraft(term, target),
    count: counts[term.src] ?? null,
    excluded: term.excluded,
  };
}

export function toDraftRow(draft: DictDraft): DictRow {
  return { key: DRAFT_KEY, ...draft, count: null, excluded: false };
}
