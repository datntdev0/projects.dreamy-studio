export type PronunciationScope = 'global' | 'voices';

export interface PronunciationEntry {
  id: number;
  term: string;
  pronunciation: string;
  caseSensitive: boolean;
  enabled: boolean;
  scope: PronunciationScope;
  voiceIds: number[];
}

export interface PronunciationDraft {
  term: string;
  pronunciation: string;
  caseSensitive: boolean;
}

export type PronunciationPatch = Partial<Omit<PronunciationEntry, 'id'>>;
