import { TargetLang, WarningKind } from '@services/models/novel.models';

export type TranslationStep = 'guide' | 'trans' | 'result' | 'warn';

export type PassageState = 'ok' | 'review';

export type WarningFilter = 'all' | WarningKind;

export type ChapterFilter = 'all' | 'none' | 'done';

export type TranslateMode = 'missing' | 'range' | 'all';

export interface TranslationView {
  step: TranslationStep;
  target: TargetLang | null;
  seq: number;
  focus: number | null;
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
