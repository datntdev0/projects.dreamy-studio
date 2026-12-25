import { DictEntryType, TargetLang } from '@services/models/novel.models';

export type DictSortKey = 'src' | 'dst' | 'type' | 'count';

export type DictTypeFilter = 'all' | DictEntryType;

export interface DictRow {
  key: string;
  src: string;
  dst: string;
  type: DictEntryType;
  note: string;
  count: number | null;
  excluded: boolean;
}

export interface DictionaryView {
  target: TargetLang | null;
  selected: string | null;
  excluded: boolean;
}
