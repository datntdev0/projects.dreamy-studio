import { LanguageKey } from '@shared/language/language.models';

export type PromptState = 'empty' | 'composing' | 'ready' | 'stale';

export type SheetState = 'none' | 'rendering' | 'done';

export type ChapterStatus = 'idle' | 'doing' | 'done';

export type StoryboardEngine = 'flow' | 'codex';

export interface SheetLayout {
  rows: number;
  cols: number;
}

export interface StoryboardSheet {
  state: SheetState;
  path: string | null;
}

export interface StoryboardFrame {
  index: number;
  row: number;
  col: number;
  path: string;
}

export interface StoryboardScene {
  id: string;
  title: string;
  description: string;
  prompt: string;
  promptState: PromptState;
  sheet: StoryboardSheet;
  frames: StoryboardFrame[];
}

export interface StoryboardChapter {
  id: string;
  no: number;
  title: string;
  scenes: StoryboardScene[];
}

export interface Storyboard {
  projectId: number;
  style: string;
  engine: StoryboardEngine;
  chapters: StoryboardChapter[];
}

export interface StoryboardFrameRef {
  sceneId: string;
  index: number;
}

export interface StoryboardView {
  chapterId: string | null;
  frame: StoryboardFrameRef | null;
  focus: string | null;
}

export interface ChapterProgress {
  scenes: number;
  prompted: number;
  rendered: number;
  frames: number;
  status: ChapterStatus;
}

export interface ChapterRow {
  chapter: StoryboardChapter;
  progress: ChapterProgress;
  active: boolean;
}

export interface SelectedFrame {
  scene: StoryboardScene;
  sceneNo: string;
  frame: StoryboardFrame;
  prompt: string;
}

export interface StoryboardContext {
  projectId: number;
  board: Storyboard;
  rows: ChapterRow[];
  chapter: StoryboardChapter | null;
  progress: ChapterProgress | null;
  selected: SelectedFrame | null;
  busy: string[];
  running: boolean;
}

export interface ComposeRequest {
  projectId: number;
  sceneId: string;
  chapterTitle: string;
  title: string;
  description: string;
}

export interface RenderRequest {
  projectId: number;
  sceneId: string;
  prompt: string;
  panels: number;
}

export interface RenderResult {
  sheet: string;
  frames: StoryboardFrame[];
}

export interface CutRequest {
  projectId: number;
  sceneId: string;
  sheet: string;
  panels: number;
}

export interface EngineOption {
  id: StoryboardEngine;
  labelKey: LanguageKey;
}

export type FrameCellState = 'frame' | 'loading' | 'empty' | 'unused';

export interface FrameCell {
  index: number;
  state: FrameCellState;
  frame: StoryboardFrame | null;
}
