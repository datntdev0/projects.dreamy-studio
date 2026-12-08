import { LanguageKey } from '@shared/language/language.models';

export type SheetState = 'none' | 'rendering' | 'done';

export type ChapterStatus = 'idle' | 'doing' | 'done';

export type StoryboardEngine = 'flow' | 'codex';

export type StoryboardTab = 'sketch' | 'hifi';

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

export interface AssetPick {
  id: string | null;
  name: string;
}

export interface StoryboardScene {
  id: string;
  title: string;
  description: string;
  prompt: string;
  stale: boolean;
  sheet: StoryboardSheet;
  frames: StoryboardFrame[];
  setting: AssetPick | null;
  outfits: Record<string, AssetPick>;
}

export interface StoryboardChapter {
  id: string;
  no: number;
  title: string;
  scenes: StoryboardScene[];
}

export interface Storyboard {
  projectId: number;
  engine: StoryboardEngine;
  chapters: StoryboardChapter[];
}

export interface StoryboardFrameRef {
  sceneId: string;
  index: number;
}

export interface StoryboardView {
  tab: StoryboardTab;
  chapterId: string | null;
  scene: string | null;
  frame: StoryboardFrameRef | null;
  focus: string | null;
}

export interface ChapterProgress {
  scenes: number;
  planned: number;
  rendered: number;
  frames: number;
  status: ChapterStatus;
}

export interface ChapterRow {
  chapter: StoryboardChapter;
  progress: ChapterProgress;
  active: boolean;
}

export interface SelectedScene {
  scene: StoryboardScene;
  sceneNo: string;
}

export interface SelectedFrame {
  scene: StoryboardScene;
  sceneNo: string;
  frame: StoryboardFrame;
}

export interface StoryboardContext {
  projectId: number;
  board: Storyboard;
  rows: ChapterRow[];
  chapter: StoryboardChapter | null;
  progress: ChapterProgress | null;
  selected: SelectedFrame | null;
  activeScene: SelectedScene | null;
  characters: StoryboardCharacter[];
  busy: string[];
  running: boolean;
}

export interface StoryboardCharacter {
  id: string;
  name: string;
  color: string;
  colorKey: LanguageKey;
  swatch: string;
}

export interface FigureColorOption {
  color: string;
  labelKey: LanguageKey;
}

export interface FigureColor {
  name: string;
  color: string;
}

export interface RenderRequest {
  projectId: number;
  sceneId: string;
  description: string;
  prompt: string;
  characters: FigureColor[];
}

export interface RenderResult {
  sheet: string;
  frames: StoryboardFrame[];
}

export interface CutRequest {
  projectId: number;
  sceneId: string;
  sheet: string;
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
