import { SegmentOption } from '@components/segments';
import { LibraryVoice } from '@services/models/library.models';

import { LibraryTranslate } from './library.models';
import { PronunciationDraft, PronunciationEntry } from './library.pronunciations.models';
import { PronunciationScope } from './library.pronunciations.models';

const SCOPES: PronunciationScope[] = ['global', 'voices'];

export const EMPTY_DRAFT: PronunciationDraft = {
  term: '',
  pronunciation: '',
  note: '',
  caseSensitive: false,
};

export function scopeOptions(translate: LibraryTranslate): SegmentOption[] {
  return [
    { value: 'global', label: translate('library.pronunciation.scope.global') },
    { value: 'voices', label: translate('library.pronunciation.scope.voices') },
  ];
}

export function voiceScopeOptions(translate: LibraryTranslate): SegmentOption[] {
  return [
    { value: 'voices', label: translate('library.pronunciation.scope.voice') },
    { value: 'global', label: translate('library.pronunciation.scope.all') },
  ];
}

export function isPronunciationScope(value: string): value is PronunciationScope {
  return SCOPES.includes(value as PronunciationScope);
}

export function termKey(entry: Pick<PronunciationEntry, 'term' | 'caseSensitive'>): string {
  const term = entry.term.trim();
  return entry.caseSensitive ? term : term.toLowerCase();
}

export function isDraftComplete(draft: PronunciationDraft): boolean {
  return draft.term.trim().length > 0 && draft.pronunciation.trim().length > 0;
}

export function matchesQuery(entry: PronunciationEntry, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return `${entry.term} ${entry.pronunciation}`.toLowerCase().includes(needle);
}

export function filterEntries(entries: PronunciationEntry[], query: string): PronunciationEntry[] {
  return entries.filter((entry) => matchesQuery(entry, query));
}

export function entryById(entries: PronunciationEntry[], id: number): PronunciationEntry | null {
  return entries.find((entry) => entry.id === id) ?? null;
}

export function appliesToVoice(entry: PronunciationEntry, voiceId: number): boolean {
  return entry.scope === 'global' || entry.voiceIds.includes(voiceId);
}

export function otherVoiceCount(entry: PronunciationEntry, voiceId: number): number {
  return entry.scope === 'voices' ? entry.voiceIds.filter((id) => id !== voiceId).length : 0;
}

function byVoiceThenTerm(first: PronunciationEntry, second: PronunciationEntry): number {
  if (first.scope !== second.scope) return first.scope === 'voices' ? -1 : 1;
  return first.term.localeCompare(second.term);
}

export function entriesForVoice(
  entries: PronunciationEntry[],
  voiceId: number,
): PronunciationEntry[] {
  return entries.filter((entry) => appliesToVoice(entry, voiceId)).sort(byVoiceThenTerm);
}

export function scopesOverlap(first: PronunciationEntry, second: PronunciationEntry): boolean {
  if (first.scope === 'global' || second.scope === 'global') {
    return first.scope === second.scope;
  }
  return first.voiceIds.some((id) => second.voiceIds.includes(id));
}

export function hasConflict(entries: PronunciationEntry[], entry: PronunciationEntry): boolean {
  return entries.some(
    (other) =>
      other.id !== entry.id && termKey(other) === termKey(entry) && scopesOverlap(other, entry),
  );
}

export function draftConflicts(entries: PronunciationEntry[], draft: PronunciationDraft): boolean {
  const candidate: PronunciationEntry = {
    ...draft,
    id: 0,
    createdAt: '',
    updatedAt: '',
    enabled: true,
    scope: 'global',
    voiceIds: [],
  };
  return hasConflict(entries, candidate);
}

export function voiceDraftConflicts(
  entries: PronunciationEntry[],
  draft: PronunciationDraft,
  voiceId: number,
): boolean {
  const candidate: PronunciationEntry = {
    ...draft,
    id: 0,
    createdAt: '',
    updatedAt: '',
    enabled: true,
    scope: 'voices',
    voiceIds: [voiceId],
  };
  return hasConflict(entries, candidate);
}

export function toggledIds(ids: number[], id: number): number[] {
  return ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id];
}

export function voiceNames(entry: PronunciationEntry, voices: LibraryVoice[]): string {
  return voices
    .filter((voice) => entry.voiceIds.includes(voice.id))
    .map((voice) => voice.name)
    .join(', ');
}

export function filterVoices(voices: LibraryVoice[], query: string): LibraryVoice[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return voices;
  return voices.filter((voice) => voice.name.toLowerCase().includes(needle));
}
