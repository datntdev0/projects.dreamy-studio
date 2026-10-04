export type StorybookEntryKind = 'character' | 'location' | 'artifact';

export interface StorybookBeat {
  no: number;
  sceneId: string;
  from: string;
  to: string;
  startMs: number;
  endMs: number;
  summary: string;
  shot: string;
  characters: string[];
  location: string | null;
  prompt: string;
  image: string | null;
  cast: string[];
  place: string | null;
}

export interface StorybookChapter {
  id: string;
  no: number;
  title: string;
  beatSeconds: number;
  totalMs: number;
  beats: StorybookBeat[];
}

export interface StorybookEntry {
  id: string;
  kind: StorybookEntryKind;
  name: string;
  image: string | null;
}

export interface Storybook {
  chapters: StorybookChapter[];
  entries: StorybookEntry[];
}

export interface StorybookView {
  chapterId: string | null;
  beatNo: number | null;
}

export const NARRATION_MEDIA_PREFIX = 'ab:';

export function emptyStorybookView(): StorybookView {
  return { chapterId: null, beatNo: null };
}

export function narrationMediaId(projectId: number, chapterId: string): string {
  return `${NARRATION_MEDIA_PREFIX}${projectId}:${chapterId}`;
}
