import { LanguageKey } from '@shared/language/language.models';

export type CharacterRole = 'main' | 'support' | 'extra';

export type CharacterStyleId = '2D_chinese_guofeng' | '3D_chinese_traditional';

export type CharacterEngineId = 'flow' | 'codex';

export type SheetSource = 'generated' | 'uploaded' | 'library';

export type CharacterRenameResult = 'ok' | 'empty' | 'duplicate';

export interface SheetFile {
  path: string;
  source: SheetSource;
  engine: CharacterEngineId | null;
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
  engine: CharacterEngineId;
  style: CharacterStyleId;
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
  baseOutfit: string;
  base: string[];
  outfit: string[];
}

export interface CharacterEngineDef {
  id: CharacterEngineId;
  labelKey: LanguageKey;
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

export interface CharacterSheetTask {
  key: string;
  characterId: string;
  outfitId: string;
  engine: CharacterEngineId;
  prompt: string;
  referencePath: string | null;
}

export interface CharacterRunParams {
  sheets: CharacterSheetTask[];
}

export type SheetImportSource =
  { kind: 'file'; path: string } | { kind: 'library'; imageId: number };

export interface ImportSheetRequest {
  projectId: number;
  characterId: string;
  outfitId: string;
  source: SheetImportSource;
}
