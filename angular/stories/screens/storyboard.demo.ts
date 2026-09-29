import { RenderResult, StoryboardFrame } from '@features/storyboard/storyboard.models';
import { SHEET_LAYOUT } from '@features/storyboard/storyboard.rules';

import { MOCKUP_IMAGE } from './mockup';

const STORYBOARD_DEMO: Record<string, number[]> = {
  's1-1': [0, 1, 2, 3, 4, 5, 6, 7, 8],
  's1-2': [0, 1, 2, 3, 4],
  's1-3': [0, 1, 2, 3, 4, 5, 6],
  's2-1': [0, 1, 2, 3, 4, 5],
  's2-2': [0, 1, 2, 3, 4, 5, 6, 7, 8],
  's4-1': [0, 1, 2, 3, 4, 5],
  's4-2': [0, 1, 2, 3, 4, 5, 6, 7, 8],
  's4-3': [0, 1, 2, 3, 4, 5, 6, 7, 8],
  's5-1': [0, 1, 2, 3, 4, 5, 6, 7, 8],
  's5-2': [0, 1, 2, 3, 4, 5],
};

function sheetPathOf(sceneId: string): string {
  return `${MOCKUP_IMAGE}#${sceneId}`;
}

function frameOf(sceneId: string, index: number): StoryboardFrame {
  return {
    index,
    row: Math.floor(index / SHEET_LAYOUT.cols),
    col: index % SHEET_LAYOUT.cols,
    path: MOCKUP_IMAGE,
  };
}

export function demoRender(sceneId: string): RenderResult | null {
  const frames = STORYBOARD_DEMO[sceneId];
  return frames
    ? { sheet: sheetPathOf(sceneId), frames: frames.map(frameOf.bind(null, sceneId)) }
    : null;
}

export function demoFramesOf(sheet: string): StoryboardFrame[] | null {
  const sceneId = Object.keys(STORYBOARD_DEMO).find((id) => sheetPathOf(id) === sheet);
  return sceneId ? (demoRender(sceneId)?.frames ?? null) : null;
}
