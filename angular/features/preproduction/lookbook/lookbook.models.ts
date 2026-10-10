import { ChapterRow } from '@services/models/novel.models';
import { PromptKindId } from '@services/models/prompt.models';
import { LanguageKey } from '@shared/language/language.models';

export type LookbookKind = 'character' | 'location' | 'artifact';

export type LookbookAspect = 'portrait' | 'landscape' | 'square';

export type LookbookEngineId = 'codex';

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

export interface LookbookGroup {
  id: string;
  kind: LookbookKind;
  name: string;
}

export type LookbookSource = 'generated' | 'uploaded' | 'library';

export interface LookbookVersion {
  no: number;
  path: string;
  at: string;
  source: LookbookSource;
}

export interface LookbookVariant {
  id: string;
  name: string;
  base: boolean;
  description: string;
  prompt: string;
  active: number | null;
  versions: LookbookVersion[];
}

export interface LookbookEntry {
  id: string;
  kind: LookbookKind;
  kbId: string | null;
  name: string;
  groupId: string | null;
  description: string;
  chapters: string[];
  variants: LookbookVariant[];
}

export interface LookbookBook {
  engine: LookbookEngineId;
  groups: LookbookGroup[];
  entries: LookbookEntry[];
  seq: number;
}

export interface LookbookVersionNav {
  index: number;
  count: number;
  prev: number | null;
  next: number | null;
}

export interface LookbookImage {
  path: string;
  at: string;
  source: LookbookSource;
}

export interface LookbookRandomRequest {
  projectId: number;
  entryId: string;
  variantId: string;
}

export interface LookbookGenerateRequest {
  projectId: number;
  entryId: string;
  variantId: string;
  engine: LookbookEngineId;
  prompt: string;
  referencePath: string | null;
}

export type LookbookImportSource =
  { kind: 'file'; path: string } | { kind: 'library'; imageId: number };

export interface LookbookImportRequest {
  projectId: number;
  entryId: string;
  variantId: string;
  source: LookbookImportSource;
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
