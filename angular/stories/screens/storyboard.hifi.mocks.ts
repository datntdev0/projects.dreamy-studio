import { HifiFrameState, HifiGenerateRequest } from '@features/storyboard/storyboard.hifi.models';
import { HifiLookbookWire, HifiLookEntryWire } from '@features/storyboard/storyboard.hifi.models';
import { HifiLookVariantWire, StoryboardHifi } from '@features/storyboard/storyboard.hifi.models';
import { PromptDefault } from '@services/models/prompt.models';

import { delay } from './novel-screen.helpers';
import { IpcHandlers } from './screen.mocks';
import { hifiArt, lookArt } from './storyboard.hifi.art';

const GENERATE_MS = 1400;
const FLAKY_KEY = 's1-2#3';
const WREN = 'E1';
const MARO = 'E3';
const OILSKIN = 'oilskin';
const LANTERN = 'E18';
const PURPLE = '#9a7bd8';
const ORANGE = '#e08a3c';
const RESTYLED = 'restyled';

const HIFI_TEMPLATE = [
  'Create a high-fidelity image based on Image 1 (storyboard frame {{frame.no}}).',
  'Keep exactly the composition, camera angle, framing, character positions, poses and scale from Image 1.',
  'Replace each colored figure with the matching character from the character sheets:',
  '{{characters.mapping}}',
  'Each character must match their character sheet exactly: face, hairstyle, outfit, colors, props, proportions.',
  'Scene: {{scene.description}}',
  'Aspect ratio: {{aspect}}. Single image, no panel borders.',
].join('\n');

interface VariantSeed {
  id: string;
  name: string;
  versions: number;
}

function variantOf(
  name: string,
  color: string,
  wide: boolean,
  seed: VariantSeed,
): HifiLookVariantWire {
  const versions = Array.from({ length: seed.versions }, (_item, index) => ({
    no: index + 1,
    path: lookArt(name, `${seed.name} v${index + 1}`, color, wide),
  }));
  return {
    id: seed.id,
    name: seed.name,
    base: seed.id === 'base',
    active: seed.versions,
    versions,
  };
}

function entry(
  kind: string,
  kbId: string,
  name: string,
  color: string,
  variants: VariantSeed[],
): HifiLookEntryWire {
  const wide = kind === 'location';
  return {
    id: `lb-${kbId}`,
    kind,
    kbId,
    name,
    variants: variants.map(variantOf.bind(null, name, color, wide)),
  };
}

export const HIFI_LOOKBOOK: HifiLookbookWire = {
  entries: [
    entry('character', WREN, 'Wren Aldous', PURPLE, [
      { id: 'base', name: 'Ảnh gốc', versions: 1 },
      { id: OILSKIN, name: 'Áo dầu đi biển', versions: 2 },
      { id: 'knit', name: 'Áo len đan', versions: 1 },
    ]),
    entry('character', MARO, 'Maro Quill', ORANGE, [
      { id: 'base', name: 'Ảnh gốc', versions: 1 },
      { id: 'grey-coat', name: 'Áo khoác xám', versions: 1 },
    ]),
    entry('location', 'E11', 'Harrowmere', '#6f8fa8', [
      { id: 'base', name: 'Ảnh gốc', versions: 1 },
      { id: 'day', name: 'Ban ngày', versions: 1 },
      { id: 'night', name: 'Ban đêm', versions: 2 },
    ]),
    entry('location', 'E9', 'Tháp Đèn', '#b69a5e', [
      { id: 'base', name: 'Ảnh gốc', versions: 1 },
      { id: 'night', name: 'Ban đêm', versions: 1 },
    ]),
    entry('location', 'E10', 'Bến Chìm', '#4f7d7a', [{ id: 'base', name: 'Ảnh gốc', versions: 1 }]),
    entry('artifact', 'E14', 'Cuốn sổ cái', '#8a6b4a', [
      { id: 'base', name: 'Ảnh gốc', versions: 1 },
    ]),
    entry('artifact', LANTERN, 'Ngọn đèn đồng', '#c99a3e', [
      { id: 'base', name: 'Ảnh gốc', versions: 1 },
    ]),
  ],
};

function activeOf(kbId: string, variantId: string): string {
  const variant = HIFI_LOOKBOOK.entries
    .find((item) => item.kbId === kbId)
    ?.variants.find((item) => item.id === variantId);
  return variant?.versions.at(-1)?.path ?? '';
}

function sceneRefs(variant: string): string[] {
  const wren =
    variant === RESTYLED ? lookArt('Wren Aldous', 'v0', PURPLE, false) : activeOf(WREN, OILSKIN);
  return [wren, activeOf('E11', 'night')].sort();
}

function approvedFrame(
  sceneId: string,
  index: number,
  refs: string[],
  status: HifiFrameState['status'],
): HifiFrameState {
  return {
    status,
    renders: [
      {
        no: 1,
        path: hifiArt([PURPLE], true, sceneId.length * 7 + index),
        at: '2026-12-07T10:00:00Z',
        refs,
      },
    ],
    active: 1,
    cast: null,
    extra: [],
    removed: [],
    note: '',
  };
}

function defaultDoc(projectId: number): StoryboardHifi {
  const refs = sceneRefs('current');
  return {
    projectId,
    settings: { refPolicy: 'gate', approvePolicy: 'auto', continuity: true },
    scenes: {
      's1-1': {
        looks: { [WREN]: OILSKIN },
        location: null,
        locationVariant: null,
        cast: null,
        props: [],
      },
    },
    frames: {
      's1-1#0': approvedFrame('s1-1', 0, refs, 'approved'),
      's1-1#1': approvedFrame('s1-1', 1, refs, 'approved'),
      's1-1#2': approvedFrame('s1-1', 2, sceneRefs(RESTYLED), 'approved'),
      's1-1#3': approvedFrame('s1-1', 3, refs, 'approved'),
      's1-2#0': approvedFrame('s1-2', 0, [activeOf(MARO, 'grey-coat')], 'review'),
    },
  };
}

interface HifiMockState {
  docs: Record<number, StoryboardHifi>;
  seq: number;
  flaked: boolean;
}

function colorsOf(prompt: string): string[] {
  return [prompt.includes('Wren') ? PURPLE : '', prompt.includes('Maro') ? ORANGE : ''].filter(
    Boolean,
  );
}

async function generate(
  state: HifiMockState,
  request: HifiGenerateRequest,
): Promise<{ path: string }> {
  await delay(GENERATE_MS);
  const key = `${request.sceneId}#${request.index}`;
  if (key === FLAKY_KEY && !state.flaked) {
    state.flaked = true;
    throw { code: 'engine', detail: 'Engine timeout (504).' };
  }
  state.seq += 1;
  return { path: hifiArt(colorsOf(request.prompt), /night/i.test(request.prompt), state.seq * 5) };
}

function getDoc(state: HifiMockState, args: Record<string, unknown>): StoryboardHifi {
  const projectId = Number(args['projectId']);
  state.docs[projectId] ??= defaultDoc(projectId);
  return structuredClone(state.docs[projectId]);
}

function saveDoc(state: HifiMockState, args: Record<string, unknown>): null {
  state.docs[Number(args['projectId'])] = structuredClone(args['hifi'] as StoryboardHifi);
  return null;
}

function promptDefaults(): PromptDefault[] {
  return [{ kind: 'storyboard.hifi', body: HIFI_TEMPLATE }];
}

export function storyboardHifiHandlers(): IpcHandlers {
  const state: HifiMockState = { docs: {}, seq: 0, flaked: false };
  return {
    lookbook_get: () => structuredClone(HIFI_LOOKBOOK),
    prompt_defaults_get: promptDefaults,
    storyboard_hifi_get: (args) => getDoc(state, args),
    storyboard_hifi_save: (args) => saveDoc(state, args),
    storyboard_hifi_generate: (args) => generate(state, args['request'] as HifiGenerateRequest),
  };
}
