import {
  ArtGenerateRequest,
  ArtGenerateResult,
  ArtStyle,
} from '@features/artstyle/artstyle.models';
import { composePrompt, recipeOf } from '@features/artstyle/artstyle.rules';

import { IpcHandlers } from '../screens/screen.mocks';
import { ART_STYLE_FIXTURES, IMPORTED_STYLE, PREVIEW_PROMPTS } from './artstyle.fixtures';

const PREVIEW_MS = 1200;
const EXPORT_DIR = 'D:\\Dreamy\\Exports';
const PREVIEW_ERROR = 'claude exited with code 1: authentication required, run `claude login`.';

export interface ArtStyleScenario {
  previewFails?: boolean;
  provider?: string;
}

interface ArtStyleMockState {
  scenario: ArtStyleScenario;
  styles: ArtStyle[];
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function saveStyle(state: ArtStyleMockState, args: Record<string, unknown>): ArtStyle {
  const style = clone(args['style'] as ArtStyle);
  const exists = state.styles.some((item) => item.id === style.id);
  state.styles = exists
    ? state.styles.map((item) => (item.id === style.id ? style : item))
    : [...state.styles, style];
  return style;
}

function deleteStyle(state: ArtStyleMockState, args: Record<string, unknown>): void {
  state.styles = state.styles.filter((item) => item.id !== args['id']);
}

function importStyle(state: ArtStyleMockState): ArtStyle {
  const style = { ...clone(IMPORTED_STYLE), id: `${IMPORTED_STYLE.id}-${state.styles.length}` };
  state.styles = [...state.styles, style];
  return style;
}

function exportPath(state: ArtStyleMockState, args: Record<string, unknown>): string | null {
  const style = state.styles.find((item) => item.id === args['id']);
  return style
    ? `${EXPORT_DIR}\\${style.name.toLowerCase().replaceAll(' ', '-')}.dstyle.json`
    : null;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function generate(
  state: ArtStyleMockState,
  args: Record<string, unknown>,
): Promise<ArtGenerateResult> {
  const request = args['request'] as ArtGenerateRequest;
  await delay(PREVIEW_MS);
  if (state.scenario.previewFails) {
    throw { code: 'backendFailed', detail: PREVIEW_ERROR };
  }
  const style = state.styles.find((item) => item.id === request.styleId);
  const recipe = style ? recipeOf(style, request.kind) : null;
  return {
    prompt: composePrompt(recipe, PREVIEW_PROMPTS[request.kind]),
    provider: state.scenario.provider ?? 'Claude Code CLI · opus',
  };
}

export function artStyleHandlers(scenario: ArtStyleScenario = {}): IpcHandlers {
  const state: ArtStyleMockState = { scenario, styles: clone(ART_STYLE_FIXTURES) };
  return {
    art_style_list: () => clone(state.styles),
    art_style_save: (args) => saveStyle(state, args),
    art_style_delete: (args) => deleteStyle(state, args),
    art_style_import: () => importStyle(state),
    art_style_export: (args) => exportPath(state, args),
    art_style_generate: (args) => generate(state, args),
  };
}
