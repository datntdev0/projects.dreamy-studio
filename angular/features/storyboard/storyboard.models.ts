export type PromptState = 'empty' | 'composing' | 'ready' | 'stale';

export type SheetState = 'none' | 'rendering' | 'done';

export type ChapterStatus = 'idle' | 'doing' | 'done';

export interface SheetLayout {
  rows: number;
  cols: number;
}

export interface StoryboardSheet {
  state: SheetState;
  src: string | null;
}

export interface StoryboardFrame {
  index: number;
  row: number;
  col: number;
  src: string;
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
  title: string;
  description: string;
  layout: SheetLayout;
}

export interface RenderRequest {
  projectId: number;
  sceneId: string;
  prompt: string;
  layout: SheetLayout;
}

export interface RenderResult {
  src: string;
}

export type FrameCellState = 'frame' | 'loading' | 'empty' | 'unused';

export interface FrameCell {
  index: number;
  state: FrameCellState;
  frame: StoryboardFrame | null;
}
