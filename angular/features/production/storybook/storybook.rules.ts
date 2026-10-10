import { Storybook, StorybookBeat, StorybookChapter } from '@services/models/storybook.models';
import { StorybookEntry, StorybookView } from '@services/models/storybook.models';

import { blockIndex } from './storybook.edit.rules';
import { StorybookBeatRow, StorybookChapterState, StorybookPlayerState } from './storybook.models';
import { StorybookRailRow, StorybookRailSummary, StorybookStage } from './storybook.models';

export const STORYBOOK_MEDIA_SCHEME = 'dreamy-storybook';

const PERCENT = 100;

export function idlePlayer(): StorybookPlayerState {
  return {
    projectId: null,
    chapterId: null,
    status: 'idle',
    playing: false,
    positionMs: 0,
    durationMs: 0,
  };
}

export function isPlayerOn(
  state: StorybookPlayerState,
  projectId: number,
  chapterId: string,
): boolean {
  return state.status !== 'idle' && state.projectId === projectId && state.chapterId === chapterId;
}

export function drawnCount(chapter: StorybookChapter): number {
  return chapter.beats.filter((beat) => beat.image !== null).length;
}

export function chapterState(chapter: StorybookChapter): StorybookChapterState {
  if (chapter.beats.length === 0) {
    return 'idle';
  }
  return drawnCount(chapter) === chapter.beats.length ? 'done' : 'doing';
}

export function chapterTotalMs(chapter: StorybookChapter): number {
  return Math.max(chapter.totalMs, chapter.beats.at(-1)?.endMs ?? 0);
}

export function chapterTitle(chapter: StorybookChapter): string {
  return chapter.title.trim() || `#${chapter.no}`;
}

export function activeChapter(book: Storybook, view: StorybookView): StorybookChapter | null {
  const chapters = book.chapters;
  return (
    chapters.find((chapter) => chapter.id === view.chapterId) ??
    chapters.find((chapter) => chapter.beats.length > 0) ??
    chapters[0] ??
    null
  );
}

export function railRows(book: Storybook, activeId: string | null): StorybookRailRow[] {
  return book.chapters.map((chapter) => ({
    chapter,
    active: chapter.id === activeId,
    drawn: drawnCount(chapter),
    total: chapter.beats.length,
    state: chapterState(chapter),
  }));
}

export function railSummary(rows: StorybookRailRow[]): StorybookRailSummary {
  const done = rows.filter((row) => row.state === 'done').length;
  const total = rows.length;
  return { done, total, percent: total ? Math.round((done / total) * PERCENT) : 0 };
}

export function beatIndexAt(beats: StorybookBeat[], positionMs: number): number {
  let found = 0;
  beats.forEach((beat, index) => {
    if (beat.startMs <= positionMs) {
      found = index;
    }
  });
  return found;
}

export function beatIndexOf(beats: StorybookBeat[], beatNo: number | null): number {
  return Math.max(
    0,
    beats.findIndex((beat) => beat.no === beatNo),
  );
}

export function beatText(chapter: StorybookChapter, beat: StorybookBeat): string {
  const first = blockIndex(chapter, beat.from);
  const last = blockIndex(chapter, beat.to);
  if (first < 0 || last < first) {
    return '';
  }
  return chapter.blocks
    .slice(first, last + 1)
    .map((block) => block.text.trim())
    .join(' ');
}

export function beatRows(chapter: StorybookChapter, focusIndex: number): StorybookBeatRow[] {
  const totalMs = chapterTotalMs(chapter) || 1;
  return chapter.beats.map((beat, index) => ({
    beat,
    index,
    focused: index === focusIndex,
    share: ((beat.endMs - beat.startMs) / totalMs) * PERCENT,
    text: beatText(chapter, beat),
  }));
}

export function stageOf(
  player: StorybookPlayerState,
  on: boolean,
  totalMs: number,
  focus: StorybookBeat | null,
): StorybookStage {
  const positionMs = on ? player.positionMs : (focus?.startMs ?? 0);
  const total = on && player.durationMs > 0 ? player.durationMs : totalMs;
  return {
    status: on ? player.status : 'idle',
    playing: on && player.playing,
    positionMs,
    totalMs: total,
    percent: total > 0 ? Math.min(PERCENT, (positionMs / total) * PERCENT) : 0,
  };
}

export function entriesById(entries: StorybookEntry[]): Record<string, StorybookEntry> {
  return Object.fromEntries(entries.map((entry) => [entry.id, entry]));
}

export function beatKey(projectId: number, chapterId: string, beatNo: number): string {
  return `${projectId}:${chapterId}:${beatNo}`;
}

export function missingBeats(chapter: StorybookChapter): StorybookBeat[] {
  return chapter.beats.filter((beat) => beat.image === null);
}

export function clampIndex(index: number, length: number): number {
  return Math.min(Math.max(index, 0), Math.max(length - 1, 0));
}
