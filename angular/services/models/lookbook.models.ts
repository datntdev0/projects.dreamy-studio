export interface LookbookGroup {
  id: string;
  kind: LookbookKind;
  name: string;
}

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

export interface LookbookImportRequest {
  projectId: number;
  entryId: string;
  variantId: string;
  source: LookbookImportSource;
}

export type LookbookKind = 'character' | 'location' | 'artifact';

export type LookbookEngineId = 'codex';

export type LookbookSource = 'generated' | 'uploaded' | 'library';

export type LookbookImportSource =
  { kind: 'file'; path: string } | { kind: 'library'; imageId: number };

export function emptyBook(): LookbookBook {
  return { engine: 'codex', groups: [], entries: [], seq: 0 };
}
