import { PromptKindId } from '@services/models/prompt.models';
import { LanguageKey } from '@shared/language/language.models';

export type LookbookKind = 'character' | 'location' | 'artifact';

export type LookbookAspect = 'portrait' | 'landscape' | 'square';

export type LookbookEngineId = 'flow' | 'codex';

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

export interface LookbookVersion {
  no: number;
  image: string;
  at: string;
}

export interface LookbookVariant {
  id: string;
  name: string;
  base: boolean;
  prompt: string;
  versions: LookbookVersion[];
}

export interface LookbookEntry {
  id: string;
  kind: LookbookKind;
  kbId: string | null;
  name: string;
  groupId: string | null;
  description: string;
  variants: LookbookVariant[];
}

export interface LookbookBook {
  engine: LookbookEngineId;
  groups: LookbookGroup[];
  entries: LookbookEntry[];
  seq: number;
}

export interface LookbookSeedEntry extends Omit<LookbookEntry, 'kbId'> {
  kbName: string | null;
}

export interface LookbookSeed {
  groups: LookbookGroup[];
  entries: LookbookSeedEntry[];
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
