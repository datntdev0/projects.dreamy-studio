import { LibraryPronunciation } from '@services/models/library.models';

export type { PronunciationPatch, PronunciationScope } from '@services/models/library.models';

export type PronunciationEntry = LibraryPronunciation;

export interface PronunciationDraft {
  term: string;
  pronunciation: string;
  note: string;
  caseSensitive: boolean;
}
