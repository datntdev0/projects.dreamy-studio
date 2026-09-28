import { CutRequest, RenderRequest } from '@features/storyboard/storyboard.models';
import { RenderResult, Storyboard, StoryboardFrame } from '@features/storyboard/storyboard.models';
import { SHEET_LAYOUT } from '@features/storyboard/storyboard.rules';

import { delay } from './novel-screen.helpers';
import { IpcHandlers } from './screen.mocks';
import { StoryboardArtInput, storyboardSheetArt } from './storyboard.art';
import { demoFramesOf, demoRender } from './storyboard.demo';
import { composePanels, framesOf, seedStoryboard } from './storyboard.fixtures';

const RENDER_MS = 1800;
const CUT_MS = 300;
const FIRST_RENDER_SEED = 500;

interface StoryboardMockState {
  boards: Record<number, Storyboard>;
  sheets: Record<string, StoryboardArtInput>;
  seq: number;
}

function projectIdOf(args: Record<string, unknown>): number {
  return Number(args['projectId']);
}

function requestOf<T>(args: Record<string, unknown>): T {
  return args['request'] as T;
}

function createState(): StoryboardMockState {
  const board = seedStoryboard();
  return { boards: { [board.projectId]: board }, sheets: {}, seq: FIRST_RENDER_SEED };
}

async function render(state: StoryboardMockState, request: RenderRequest): Promise<RenderResult> {
  await delay(RENDER_MS);
  const demo = demoRender(request.sceneId);
  if (demo) {
    return demo;
  }
  state.seq += 1;
  const panels = composePanels({ ...request, title: '' });
  const input = { panels, layout: SHEET_LAYOUT, seed: state.seq };
  const sheet = storyboardSheetArt(input);
  state.sheets[sheet] = input;
  return { sheet, frames: framesOf(input, panels.length) };
}

async function cut(state: StoryboardMockState, request: CutRequest): Promise<StoryboardFrame[]> {
  await delay(CUT_MS);
  const demo = demoFramesOf(request.sheet);
  if (demo) {
    return demo;
  }
  const input = state.sheets[request.sheet];
  return input ? framesOf(input, input.panels.length) : seededFrames(state, request);
}

function seededFrames(state: StoryboardMockState, request: CutRequest): StoryboardFrame[] {
  const scenes = state.boards[request.projectId]?.chapters.flatMap((chapter) => chapter.scenes);
  const scene = scenes?.find((item) => item.id === request.sceneId);
  if (!scene || scene.sheet.path !== request.sheet) {
    throw { code: 'invalid', detail: 'The sheet image is missing.' };
  }
  return scene.frames;
}

function getBoard(state: StoryboardMockState, args: Record<string, unknown>): Storyboard | null {
  const board = state.boards[projectIdOf(args)];
  return board ? structuredClone(board) : null;
}

function saveBoard(state: StoryboardMockState, args: Record<string, unknown>): null {
  state.boards[projectIdOf(args)] = structuredClone(args['board'] as Storyboard);
  return null;
}

export function storyboardHandlers(): IpcHandlers {
  const state = createState();
  return {
    storyboard_get: (args) => getBoard(state, args),
    storyboard_save: (args) => saveBoard(state, args),
    storyboard_render: (args) => render(state, requestOf<RenderRequest>(args)),
    storyboard_cut: (args) => cut(state, requestOf<CutRequest>(args)),
  };
}
