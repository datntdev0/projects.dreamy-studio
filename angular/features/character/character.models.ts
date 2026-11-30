import { LanguageKey } from '@shared/language/language.models';

export type CharacterRole = 'main' | 'support' | 'extra';

export type CharacterStyleId = 'oil' | 'concept' | 'anime' | 'storybook';

export type CharacterProviderId = 'gemini' | 'comfy' | 'codex';

export type SheetSource = 'generated' | 'uploaded' | 'library';

export type CharacterRenameResult = 'ok' | 'empty' | 'duplicate';

export interface SheetFile {
  path: string;
  source: SheetSource;
  provider: CharacterProviderId | null;
  prompt: string;
  reference: boolean;
  at: string;
}

export interface SheetVersion extends SheetFile {
  no: number;
}

export interface CharacterOutfit {
  id: string;
  name: string;
  base: boolean;
  desc: string;
  prompt: string;
  versions: SheetVersion[];
  active: number | null;
}

export interface Character {
  id: string;
  name: string;
  kbId: string | null;
  role: CharacterRole;
  look: string;
  outfits: CharacterOutfit[];
}

export interface CharacterBook {
  provider: CharacterProviderId;
  characters: Character[];
  seq: number;
}

export interface CharacterView {
  characterId: string | null;
  outfitId: string | null;
  focus: string | null;
}

export interface CharacterStyleDef {
  id: CharacterStyleId;
  labelKey: LanguageKey;
  text: string;
}

export interface CharacterProviderDef {
  id: CharacterProviderId;
  labelKey: LanguageKey;
  available: boolean;
}

export interface CharacterRoleDef {
  id: CharacterRole;
  labelKey: LanguageKey;
}

export interface CharacterRoleGroup {
  role: CharacterRoleDef;
  characters: Character[];
}

export interface SheetRef {
  characterId: string;
  outfitId: string;
}

export interface SheetTarget extends SheetRef {
  character: Character;
  outfit: CharacterOutfit;
}

export interface CharacterProgress {
  done: number;
  total: number;
  percent: number;
}

export interface KbCandidate {
  kbId: string;
  name: string;
  titles: string[];
  aliases: string[];
  chapters: number[];
  evidence: number;
  looks: KbLookFact[];
}

export interface KbLookFact {
  id: string;
  pred: string;
  quotes: string[];
}

export interface CharacterContext {
  projectId: number;
  book: CharacterBook;
  view: CharacterView;
  character: Character | null;
  outfit: CharacterOutfit | null;
  groups: CharacterRoleGroup[];
  progress: CharacterProgress;
  missing: SheetTarget[];
  running: string[];
  candidates: KbCandidate[];
}

export interface GenerateSheetRequest {
  projectId: number;
  characterId: string;
  outfitId: string;
  prompt: string;
  provider: CharacterProviderId;
  referencePath: string | null;
}

export type SheetImportSource =
  { kind: 'file'; path: string } | { kind: 'library'; imageId: number };

export interface ImportSheetRequest {
  projectId: number;
  characterId: string;
  outfitId: string;
  source: SheetImportSource;
}
