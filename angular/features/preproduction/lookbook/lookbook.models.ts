import { LookbookBook, LookbookEngineId, LookbookEntry } from '@services/models/lookbook.models';
import { LookbookGroup, LookbookKind, LookbookVariant } from '@services/models/lookbook.models';
import { ChapterRow } from '@services/models/novel.models';
import { PromptKindId } from '@services/models/prompt.models';
import { LanguageKey } from '@shared/language/language.models';

export type { LookbookBook, LookbookEngineId } from '@services/models/lookbook.models';
export type { LookbookEntry, LookbookGroup } from '@services/models/lookbook.models';
export type { LookbookKind, LookbookVariant } from '@services/models/lookbook.models';
export type { LookbookImage, LookbookImportSource } from '@services/models/lookbook.models';
export type { LookbookSource, LookbookVersion } from '@services/models/lookbook.models';
export type { LookbookGenerateRequest } from '@services/models/lookbook.models';
export type { LookbookImportRequest } from '@services/models/lookbook.models';
export type { LookbookRandomRequest } from '@services/models/lookbook.models';

export type LookbookAspect = 'portrait' | 'landscape' | 'square';

export type LookbookDescribeScope = 'missing' | 'range' | 'all';

export interface LookbookDescribeDraft {
  scope: LookbookDescribeScope;
  fromSeq: number;
  toSeq: number;
  kinds: LookbookKind[];
  batchSize: number;
  maxAttempts: number;
}

export interface LookbookDescribePlan {
  run: ChapterRow[];
  covered: number[];
  busy: number[];
  missing: number[];
}

export interface LookbookVisualDraft {
  entryIds: string[];
  maxAttempts: number;
}

export interface LookbookVisualRow {
  entry: LookbookEntry;
  variants: number;
  drawn: number;
  busy: boolean;
}

export interface LookbookVisualGroup {
  kind: LookbookKindDef;
  rows: LookbookVisualRow[];
}

export interface LookbookBaseDef {
  nameKey: LanguageKey;
  hintKey: LanguageKey;
  prompt: PromptKindId;
}

export interface LookbookKindDef {
  id: LookbookKind;
  icon: string;
  labelKey: LanguageKey;
  variantKey: LanguageKey;
  addKey: LanguageKey;
  newNameKey: LanguageKey;
  aspect: LookbookAspect;
  prompt: PromptKindId;
  base: LookbookBaseDef | null;
}

export interface LookbookEngineDef {
  id: LookbookEngineId;
  labelKey: LanguageKey;
}

export interface KbSubject {
  kbId: string;
  kind: LookbookKind;
  name: string;
  looks: string[];
}

export interface LookbookVersionNav {
  index: number;
  count: number;
  prev: number | null;
  next: number | null;
}

export interface LookbookTarget {
  entry: LookbookEntry;
  variant: LookbookVariant;
}

export interface LookbookVariantRef {
  entryId: string;
  variantId: string;
}

export interface LookbookView {
  kind: LookbookKind;
  entryId: string | null;
  variantId: string | null;
}

export interface LookbookProgress {
  done: number;
  total: number;
  percent: number;
}

export interface LookbookTab {
  def: LookbookKindDef;
  count: number;
  progress: LookbookProgress;
}

export interface LookbookSection {
  group: LookbookGroup | null;
  entries: LookbookEntry[];
}

export interface LookbookContext {
  projectId: number;
  book: LookbookBook;
  view: LookbookView;
  kind: LookbookKindDef;
  tabs: LookbookTab[];
  groups: LookbookGroup[];
  sections: LookbookSection[];
  entry: LookbookEntry | null;
  variant: LookbookVariant | null;
  candidates: KbSubject[];
  progress: LookbookProgress;
}
