import { ScriptingDiffOp, ScriptingDiffStats } from '@services/models/assistant.models';
import { LanguageKey } from '@shared/language/language.models';

export interface DiffRowLike {
  op: ScriptingDiffOp;
}

export interface DiffRowEntry<T extends DiffRowLike> {
  kind: 'row';
  key: string;
  row: T;
}

export interface DiffGapEntry {
  kind: 'gap';
  key: string;
  count: number;
}

export type DiffEntry<T extends DiffRowLike> = DiffRowEntry<T> | DiffGapEntry;

export type DiffStatKeys = Partial<Record<keyof ScriptingDiffStats, LanguageKey>>;

export interface DiffStatView {
  op: keyof ScriptingDiffStats;
  mark: string;
  count: number;
  key: LanguageKey;
}

export interface ActionStatusView {
  icon: string;
  key: LanguageKey;
}
