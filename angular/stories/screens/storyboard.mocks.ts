// prettier-ignore
import { ComposeRequest, RenderRequest, RenderResult, Storyboard } from '@features/storyboard/storyboard.models';

import { delay } from './novel-screen.helpers';
import { IpcHandlers } from './screen.mocks';
import { storyboardSheetArt } from './storyboard.art';
import { composePrompt, seedStoryboard, STORYBOARD_STYLE } from './storyboard.fixtures';

const COMPOSE_MS = 1200;
const RENDER_MS = 1800;
const FIRST_RENDER_SEED = 500;

interface StoryboardMockState {
  boards: Record<number, Storyboard>;
  seq: number;
}

function projectIdOf(args: Record<string, unknown>): number {
  return Number(args['projectId']);
}

function createState(): StoryboardMockState {
  const board = seedStoryboard();
  return { boards: { [board.projectId]: board }, seq: FIRST_RENDER_SEED };
}

async function compose(state: StoryboardMockState, request: ComposeRequest): Promise<string> {
  await delay(COMPOSE_MS);
  return composePrompt(request, state.boards[request.projectId]?.style ?? STORYBOARD_STYLE);
}

async function render(state: StoryboardMockState, request: RenderRequest): Promise<RenderResult> {
  await delay(RENDER_MS);
  state.seq += 1;
  return {
    src: storyboardSheetArt({ prompt: request.prompt, layout: request.layout, seed: state.seq }),
  };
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
    storyboard_compose: (args) => compose(state, args as unknown as ComposeRequest),
    storyboard_render: (args) => render(state, args as unknown as RenderRequest),
  };
}
