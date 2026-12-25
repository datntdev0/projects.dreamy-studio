import { DictEntry, TargetLang, WarningKind } from '@services/models/novel.models';

export type TranslationStep = 'dict' | 'guide' | 'trans' | 'result' | 'warn';

export type DictSortKey = 'src' | 'dst' | 'type' | 'count';

export interface DictRow extends DictEntry {
  count: number | null;
}

export type PassageState = 'ok' | 'review';

export type WarningFilter = 'all' | WarningKind;

export type ChapterFilter = 'all' | 'none' | 'done';

export type TranslateMode = 'missing' | 'range' | 'all';

export interface TranslationView {
  step: TranslationStep;
  target: TargetLang | null;
  seq: number;
  focus: number | null;
  newEntry: boolean;
}

export interface TranslateRequest {
  mode: TranslateMode;
  from: number;
  to: number;
  overwrite: boolean;
}

export interface TranslateSummary {
  run: number[];
  runIds: string[];
  keep: number[];
  overwrite: number[];
  noSource: number[];
  busy: number[];
  missing: number[];
}

export interface TranslateDialogRequest {
  novelId: number;
  preset: Partial<TranslateRequest>;
}
