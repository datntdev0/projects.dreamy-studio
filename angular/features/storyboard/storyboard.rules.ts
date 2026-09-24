import { ChapterProgress, ChapterRow, ChapterStatus, EngineOption } from './storyboard.models';
import { FrameCell, PromptState, SelectedFrame, SheetLayout } from './storyboard.models';
import { Storyboard, StoryboardChapter, StoryboardFrame } from './storyboard.models';
import { StoryboardFrameRef, StoryboardScene, StoryboardView } from './storyboard.models';

const PANEL_LINE = /^\s*panel\s+(\d+)\s*:\s*(.+)$/i;

export const SHEET_LAYOUT: SheetLayout = { rows: 3, cols: 3 };

export const SHEET_PANELS = SHEET_LAYOUT.rows * SHEET_LAYOUT.cols;

export const STORYBOARD_ENGINES: EngineOption[] = [
  { id: 'flow', labelKey: 'character.engine.flow' },
  { id: 'codex', labelKey: 'character.engine.codex' },
];

export const EMPTY_BOARD_VIEW: StoryboardView = { chapterId: null, frame: null, focus: null };

function panelNumbers(prompt: string): number[] {
  const numbers: number[] = [];
  for (const line of prompt.split('\n')) {
    const match = PANEL_LINE.exec(line);
    if (match) {
      numbers.push(Number(match[1]));
    }
  }
  return numbers;
}

export function usedPanels(prompt: string): number {
  const numbers = panelNumbers(prompt).filter((no) => no >= 1 && no <= SHEET_PANELS);
  return numbers.length === 0 ? SHEET_PANELS : Math.max(...numbers);
}

export function panelPrompt(prompt: string, index: number): string {
  for (const line of prompt.split('\n')) {
    const match = PANEL_LINE.exec(line);
    if (match && Number(match[1]) === index + 1) {
      return match[2].trim();
    }
  }
  return '';
}

function cellState(scene: StoryboardScene, index: number, rendering: boolean): FrameCell {
  const frame = scene.frames.find((item) => item.index === index) ?? null;
  const used = !scene.prompt.trim() || index < usedPanels(scene.prompt);
  if (rendering) {
    return { index, frame: null, state: used ? 'loading' : 'unused' };
  }
  if (frame) {
    return { index, frame, state: 'frame' };
  }
  return { index, frame: null, state: used ? 'empty' : 'unused' };
}

export function frameCells(scene: StoryboardScene, rendering: boolean): FrameCell[] {
  return Array.from({ length: SHEET_PANELS }, (_, index) => cellState(scene, index, rendering));
}

export function isRendered(scene: StoryboardScene): boolean {
  return scene.sheet.state === 'done' && scene.frames.length > 0;
}

export function hasPrompt(scene: StoryboardScene): boolean {
  return scene.prompt.trim().length > 0;
}

export function editedPromptState(scene: StoryboardScene, prompt: string): PromptState {
  if (prompt.trim().length === 0) {
    return 'empty';
  }
  return scene.sheet.state === 'done' ? 'stale' : 'ready';
}

function chapterStatus(progress: Omit<ChapterProgress, 'status'>): ChapterStatus {
  if (progress.scenes > 0 && progress.rendered === progress.scenes) {
    return 'done';
  }
  return progress.prompted > 0 || progress.rendered > 0 ? 'doing' : 'idle';
}

export function progressOf(chapter: StoryboardChapter): ChapterProgress {
  const counts = {
    scenes: chapter.scenes.length,
    prompted: chapter.scenes.filter(hasPrompt).length,
    rendered: chapter.scenes.filter(isRendered).length,
    frames: chapter.scenes.reduce(sumFrames, 0),
  };
  return { ...counts, status: chapterStatus(counts) };
}

function sumFrames(total: number, scene: StoryboardScene): number {
  return total + scene.frames.length;
}

export function activeChapter(
  board: Storyboard,
  chapterId: string | null,
): StoryboardChapter | null {
  return board.chapters.find((chapter) => chapter.id === chapterId) ?? board.chapters[0] ?? null;
}

export function chapterRows(board: Storyboard, active: StoryboardChapter | null): ChapterRow[] {
  return board.chapters.map((chapter) => ({
    chapter,
    progress: progressOf(chapter),
    active: chapter.id === active?.id,
  }));
}

export function findScene(board: Storyboard, sceneId: string): StoryboardScene | null {
  for (const chapter of board.chapters) {
    const scene = chapter.scenes.find((item) => item.id === sceneId);
    if (scene) {
      return scene;
    }
  }
  return null;
}

export function sceneNo(chapter: StoryboardChapter, sceneId: string): string {
  return `${chapter.no}.${chapter.scenes.findIndex((scene) => scene.id === sceneId) + 1}`;
}

export function chapterOfScene(board: Storyboard, sceneId: string): StoryboardChapter | null {
  return board.chapters.find((item) => item.scenes.some((scene) => scene.id === sceneId)) ?? null;
}

export function sceneNoIn(board: Storyboard, sceneId: string): string {
  const chapter = chapterOfScene(board, sceneId);
  return chapter ? sceneNo(chapter, sceneId) : '';
}

export function selectedFrame(
  board: Storyboard,
  ref: StoryboardFrameRef | null,
): SelectedFrame | null {
  const scene = ref ? findScene(board, ref.sceneId) : null;
  const frame = scene?.frames.find((item) => item.index === ref?.index);
  if (!scene || !frame) {
    return null;
  }
  return {
    scene,
    sceneNo: sceneNoIn(board, scene.id),
    frame,
    prompt: panelPrompt(scene.prompt, frame.index),
  };
}

function mapChapters(
  board: Storyboard,
  update: (chapter: StoryboardChapter) => StoryboardChapter,
): Storyboard {
  return { ...board, chapters: board.chapters.map(update) };
}

function patchIn(
  sceneId: string,
  patch: Partial<StoryboardScene>,
  chapter: StoryboardChapter,
): StoryboardChapter {
  return {
    ...chapter,
    scenes: chapter.scenes.map((scene) => (scene.id === sceneId ? { ...scene, ...patch } : scene)),
  };
}

export function patchScene(
  board: Storyboard,
  sceneId: string,
  patch: Partial<StoryboardScene>,
): Storyboard {
  return mapChapters(board, patchIn.bind(null, sceneId, patch));
}

function appendIn(
  chapterId: string,
  scene: StoryboardScene,
  chapter: StoryboardChapter,
): StoryboardChapter {
  return chapter.id === chapterId ? { ...chapter, scenes: [...chapter.scenes, scene] } : chapter;
}

export function appendScene(
  board: Storyboard,
  chapterId: string,
  scene: StoryboardScene,
): Storyboard {
  return mapChapters(board, appendIn.bind(null, chapterId, scene));
}

function removeIn(sceneId: string, chapter: StoryboardChapter): StoryboardChapter {
  return { ...chapter, scenes: chapter.scenes.filter((scene) => scene.id !== sceneId) };
}

export function removeScene(board: Storyboard, sceneId: string): Storyboard {
  return mapChapters(board, removeIn.bind(null, sceneId));
}

export function newScene(id: string): StoryboardScene {
  return {
    id,
    title: '',
    description: '',
    prompt: '',
    promptState: 'empty',
    sheet: { state: 'none', path: null },
    frames: [],
  };
}

export function pendingScenes(chapter: StoryboardChapter): StoryboardScene[] {
  return chapter.scenes.filter((scene) => !isRendered(scene) || scene.promptState === 'stale');
}

export function neighbourFrame(scene: StoryboardScene, index: number, step: number): number | null {
  const position = scene.frames.findIndex((frame) => frame.index === index) + step;
  return scene.frames[position]?.index ?? null;
}

export function framePosition(frames: StoryboardFrame[], frame: StoryboardFrame): number {
  return frames.indexOf(frame) + 1;
}
