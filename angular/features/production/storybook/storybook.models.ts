import { PickerOption } from '@components/picker';
import { StorybookBeat, StorybookChapter, StorybookEntry } from '@services/models/storybook.models';
import { StorybookImageEngine } from '@services/models/storybook.models';

export type StorybookChapterState = 'idle' | 'doing' | 'done';

export type StorybookPlayerStatus = 'idle' | 'loading' | 'ready' | 'failed';

export type StorybookRunScope = 'missing' | 'range' | 'all';

export interface StorybookRunRange {
  scope: StorybookRunScope;
  fromNo: number;
  toNo: number;
}

export interface StorybookBeatsDraft extends StorybookRunRange {
  overwrite: boolean;
  beatSeconds: number;
  maxAttempts: number;
}

export interface StorybookImagesDraft extends StorybookRunRange {
  redraw: boolean;
  engine: StorybookImageEngine;
  maxAttempts: number;
}

export interface StorybookBeatsPlan {
  run: StorybookChapter[];
  keep: number[];
  busy: number[];
  silent: number[];
  missing: number[];
}

export interface StorybookImagesPlan {
  run: StorybookChapter[];
  done: number[];
  busy: number[];
  empty: number[];
  missing: number[];
  images: number;
}

export interface StorybookPlayerState {
  projectId: number | null;
  chapterId: string | null;
  status: StorybookPlayerStatus;
  playing: boolean;
  positionMs: number;
  durationMs: number;
}

export interface StorybookRailRow {
  chapter: StorybookChapter;
  active: boolean;
  drawn: number;
  total: number;
  state: StorybookChapterState;
}

export interface StorybookRailSummary {
  done: number;
  total: number;
  percent: number;
}

export interface StorybookBeatRow {
  beat: StorybookBeat;
  index: number;
  focused: boolean;
  share: number;
  text: string;
}

export interface StorybookLookRow {
  entry: StorybookEntry;
  variantId: string;
  options: PickerOption[];
}

export interface StorybookStage {
  status: StorybookPlayerStatus;
  playing: boolean;
  positionMs: number;
  totalMs: number;
  percent: number;
}

export interface StorybookBatch {
  done: number;
  total: number;
}

export interface StorybookGeneration {
  busy: number[];
  batch: StorybookBatch | null;
}

export interface StorybookContext {
  projectId: number;
  loading: boolean;
  rail: StorybookRailRow[];
  railSummary: StorybookRailSummary;
  chapter: StorybookChapter | null;
  beats: StorybookBeatRow[];
  focus: StorybookBeat | null;
  focusIndex: number;
  drawn: number;
  stage: StorybookStage;
  entries: Record<string, StorybookEntry>;
  generation: StorybookGeneration;
}
