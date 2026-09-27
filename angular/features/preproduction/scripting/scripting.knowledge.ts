import { KbSnapshot } from '@services/models/scripting.models';

import { KbStatus } from './scripting.models';

export const EMPTY_KB: KbSnapshot = {
  analyzed: [],
  characters: [],
  places: [],
};

export function kbAvailable(kb: KbSnapshot | null): boolean {
  return kb !== null && kb.analyzed.length > 0;
}

export function kbMissing(kb: KbSnapshot | null, chapters: number[]): number[] {
  return kb !== null && kbAvailable(kb)
    ? chapters.filter((chapter) => !kb.analyzed.includes(chapter))
    : [];
}

export function kbStatusOf(kb: KbSnapshot | null, hasNovel: boolean, chapters: number[]): KbStatus {
  return {
    novel: hasNovel,
    available: hasNovel && kbAvailable(kb),
    missing: hasNovel ? kbMissing(kb, chapters) : [],
  };
}

export function kbPlaceNames(kb: KbSnapshot | null): string[] {
  return (kb?.places ?? []).map((place) => place.name);
}
