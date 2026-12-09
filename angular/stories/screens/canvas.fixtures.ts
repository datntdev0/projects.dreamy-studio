import {
  ENGINE_KEY,
  FLOW_ENGINE,
  GPT_ENGINE,
  LOCAL_ENGINE,
} from '@features/production/canvas/canvas.defs';
import {
  CanvasGraph,
  CanvasGroup,
  CanvasLink,
  CanvasNode,
} from '@features/production/canvas/canvas.models';
import {
  CanvasNodeOutput,
  CanvasResult,
  CanvasValue,
} from '@features/production/canvas/canvas.models';
import { resultOfOutput } from '@features/production/canvas/canvas.output';
import { nodeDef, usesFlow, usesRemote } from '@features/production/canvas/canvas.rules';
import { CANVAS_KIND } from '@features/production/canvas/canvas.run';
import { PipelineSnapshot, PipelineStatus, PipelineTask } from '@services/models/pipeline.models';

export type CanvasVariant = 'default' | 'missing-input';

export const CANVAS_DEMO_PROJECT = 3;

export interface CanvasRunGraph {
  nodes: CanvasNode[];
  links: CanvasLink[];
  results: Map<string, CanvasResult | null>;
}

type NodeValues = Record<string, CanvasValue>;
type Producer = (graph: CanvasRunGraph, node: CanvasNode) => CanvasResult | null;
type LinkSpec = [string, number, string, number];
type NodeSpec = [string, string, number, number, NodeValues?];

const SCENE_ART = [
  ['Moonlit pier', 214, 226],
  ['Harrowmere harbor at dusk', 24, 200],
  ['Drowned bell tower', 186, 214],
  ['Lantern room', 36, 18],
  ['Short hook frame', 262, 220],
  ['Story reel cover', 330, 240],
  ['Council hall', 28, 8],
] as const;
const SEED_DONE = ['n1', 'n2', 'n3', 'n5', 'n6', 'n7'];
const DIRTY_AFTER_MODEL_LOSS = ['n6', 'n7', 'n9'];
const MODEL_LINK_ID = 'l1';
const HISTORY_NODES = ['n1', 'n2', 'n3', 'n5', 'n6', 'n7', 'n9'];
const SEED_VERSIONS: Record<string, number> = { n6: 3, n7: 2 };
const SEED_VERSION_TIMES = ['2026-11-28T21:20:41Z', '2026-11-28T21:42:38Z', '2026-11-29T08:15:12Z'];
const MISSING_MODEL_ERROR = 'Required input “model” is not connected';
const LOCAL_T2I_NODE = 'n6';
const FLOW_MS = 2400;
const FLOW_PROJECT_ID = '7c1e2f4a-5b8d-4e1f-9a3c-2d6b8e0f1a57';
const FLOW_GENERATED_AT = Date.parse('2026-11-29T08:15:12Z');
const FLOW_SIZES: Record<string, [number, number]> = {
  '16:9': [1376, 768],
  '4:3': [1184, 864],
  '1:1': [1024, 1024],
  '3:4': [864, 1184],
  '9:16': [768, 1376],
};
const GPT_SIZES: Record<string, [number, number]> = {
  '1:1': [1024, 1024],
  '3:2': [1536, 1024],
  '2:3': [1024, 1536],
};

const PORTRAIT_HUES: Record<string, number> = { 'Elias Wren': 32, 'Maro Quill': 196 };

const NODE_TITLES: Record<string, string> = {
  model: 'Load model',
  prompttext: 'Prompt text',
  character: 'Character reference',
  libimage: 'Library image',
  t2i: 'Generate image',
  upscale: 'Upscale image',
  i2v: 'Image to video',
  tts: 'Narrate text',
  note: 'Note',
};

const NODE_MS: Record<string, number> = {
  model: 700,
  prompttext: 100,
  character: 250,
  libimage: 200,
  upscale: 1400,
  tts: 1800,
  note: 0,
};

const SEED_NODES: NodeSpec[] = [
  ['n1', 'model', 40, 40],
  [
    'n2',
    'prompttext',
    40,
    250,
    {
      text: 'Elias Wren, weathered keeper in an oilskin coat, walks the Harrowmere quay at dusk, lantern raised, fog swallowing the moorings; painterly, muted teal and amber, soft sea fog, 35mm film grain',
    },
  ],
  ['n3', 'character', 60, 580],
  [
    'n11',
    'note',
    380,
    40,
    {
      text: 'Keep the lantern glow warm and the fog cool. Elias always carries the brass lantern in his left hand.',
    },
  ],
  ['n5', 'libimage', 380, 300, { asset: 'image:2' }],
  ['n6', 't2i', 760, 40],
  ['n7', 'upscale', 1120, 40],
  ['n9', 'i2v', 1450, 40],
];

const SEED_LINKS: LinkSpec[] = [
  ['n1', 0, 'n6', 0],
  ['n2', 0, 'n6', 1],
  ['n5', 0, 'n6', 2],
  ['n3', 0, 'n6', 2],
  ['n6', 0, 'n7', 0],
  ['n7', 0, 'n9', 0],
];

const SEED_GROUPS: CanvasGroup[] = [
  { id: 'g1', title: 'Sources · Scene 03.2', color: 'info', x: 20, y: -10, w: 680, h: 990 },
  { id: 'g2', title: 'Key frame', color: 'secondary', x: 740, y: -10, w: 660, h: 440 },
  { id: 'g3', title: 'Animate & deliver', color: 'success', x: 1430, y: -10, w: 320, h: 360 },
];

function svgUri(width: number, height: number, body: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${body}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function caption(label: string, y: number): string {
  return `<text x="24" y="${y}" fill="#ffffff" fill-opacity="0.78" font-family="sans-serif" font-size="20">${label}</text>`;
}

function gradient(from: string, to: string): string {
  return `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>`;
}

function sceneArt(label: string, hueA: number, hueB: number): string {
  const sea = `hsl(${hueB}, 50%, 14%)`;
  const glow = `hsl(${(hueA + 40) % 360}, 80%, 65%)`;
  const body =
    gradient(`hsl(${hueA}, 45%, 24%)`, sea) +
    '<rect width="640" height="360" fill="url(#g)"/>' +
    `<circle cx="470" cy="110" r="34" fill="${glow}" opacity="0.85"/>` +
    `<path d="M0 250 Q80 230 160 250 T320 250 T480 250 T640 250 V360 H0Z" fill="${sea}" opacity="0.9"/>` +
    '<path d="M300 250 L316 120 H332 L348 250Z" fill="#0b0d12"/>' +
    caption(label, 338);
  return svgUri(640, 360, body);
}

function portraitArt(label: string, hue: number): string {
  const body =
    gradient(`hsl(${hue}, 40%, 26%)`, `hsl(${(hue + 30) % 360}, 45%, 12%)`) +
    '<rect width="320" height="400" fill="url(#g)"/>' +
    `<circle cx="160" cy="140" r="58" fill="hsl(${hue}, 35%, 62%)"/>` +
    `<path d="M50 400 Q60 240 160 230 Q260 240 270 400Z" fill="hsl(${hue}, 30%, 18%)"/>` +
    caption(label, 380);
  return svgUri(320, 400, body);
}

function hueOf(text: string): number {
  return [...text].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 360;
}

function poolArt(index: number): string {
  const [label, hueA, hueB] = SCENE_ART[index % SCENE_ART.length];
  return sceneArt(label, hueA, hueB);
}

export function canvasDuration(node: CanvasNode): number {
  if (node.type === 't2i') {
    return usesRemote(node) ? FLOW_MS : Number(node.values['steps']) * 90;
  }
  if (node.type === 'i2v') {
    return Number(node.values['duration']) * 450;
  }
  return NODE_MS[node.type] ?? 0;
}

export function staticResultOf(node: CanvasNode): CanvasResult | null {
  const values = node.values;
  if (node.type === 'character') {
    const name = String(values['character']);
    return {
      image: portraitArt(name, PORTRAIT_HUES[name] ?? hueOf(name)),
      meta: 'Reference sheet · approved',
    };
  }
  return null;
}

function inputSource(
  graph: CanvasRunGraph,
  node: CanvasNode,
  slot: number,
): CanvasNode | undefined {
  const link = graph.links.find((item) => item.to.node === node.id && item.to.slot === slot);
  return link && graph.nodes.find((item) => item.id === link.from.node);
}

function upstreamResult(
  graph: CanvasRunGraph,
  node: CanvasNode,
  slot: number,
): CanvasResult | null {
  const source = inputSource(graph, node, slot);
  return source ? (graph.results.get(source.id) ?? staticResultOf(source)) : null;
}

function passImage(graph: CanvasRunGraph, node: CanvasNode): string | undefined {
  const upstream = upstreamResult(graph, node, 0);
  return upstream?.image ?? upstream?.poster;
}

interface RemoteSpec {
  engine: string;
  model: string;
  aspect: string;
  size: [number, number];
  flowProjectId: string;
}

function flowSpec(node: CanvasNode): RemoteSpec {
  const aspect = String(node.values['aspect']);
  return {
    engine: FLOW_ENGINE,
    model: String(node.values['flowModel']),
    aspect,
    size: FLOW_SIZES[aspect] ?? FLOW_SIZES['16:9'],
    flowProjectId: FLOW_PROJECT_ID,
  };
}

function gptSpec(node: CanvasNode): RemoteSpec {
  const aspect = String(node.values['gptAspect']);
  return {
    engine: GPT_ENGINE,
    model: 'gpt-image',
    aspect,
    size: GPT_SIZES[aspect] ?? GPT_SIZES['1:1'],
    flowProjectId: '',
  };
}

function remoteOutput(graph: CanvasRunGraph, node: CanvasNode): CanvasNodeOutput {
  const seed = Number(node.values['seed']);
  const spec = usesFlow(node) ? flowSpec(node) : gptSpec(node);
  const [width, height] = spec.size;
  const prompt = String(inputSource(graph, node, 1)?.values['text'] ?? '');
  const flow = spec.engine === FLOW_ENGINE;
  return {
    image: poolArt(seed),
    width,
    height,
    meta: {
      engine: spec.engine,
      model: spec.model,
      aspect: spec.aspect,
      prompt,
      remotePrompt: flow ? prompt : '',
      flowProjectId: spec.flowProjectId,
      mediaId: `media-${node.id}-${seed}`,
      remoteUrl: flow ? poolArt(seed) : '',
      generatedAt: FLOW_GENERATED_AT,
    },
  };
}

function sameUrl(path: string): string {
  return path;
}

function imageResult(graph: CanvasRunGraph, node: CanvasNode): CanvasResult | null {
  if (usesRemote(node)) {
    return resultOfOutput(remoteOutput(graph, node), sameUrl);
  }
  return {
    image: poolArt(Number(node.values['seed'])),
    meta: `${String(node.values['size'])} · seed ${String(node.values['seed'])} · ${String(node.values['steps'])} steps`,
  };
}

export function canvasOutputOf(result: CanvasResult | null | undefined): CanvasNodeOutput | null {
  return result?.image
    ? {
        image: result.image,
        width: result.width ?? 0,
        height: result.height ?? 0,
        meta: result.source ?? null,
      }
    : null;
}

const PRODUCERS: Record<string, Producer> = {
  model: () => ({ meta: 'Loaded · 6.9 GB VRAM' }),
  character: (_graph, node) => staticResultOf(node),
  libimage: () => null,
  t2i: imageResult,
  upscale: (graph, node) => ({
    image: passImage(graph, node),
    meta: node.values['factor'] === '4×' ? '5376×3072 · 4×' : '2688×1536 · 2×',
  }),
  i2v: (graph, node) => {
    const poster = passImage(graph, node);
    return {
      image: poster,
      poster,
      meta: `${String(node.values['duration'])}s · ${String(node.values['fps'])} fps · ${String(node.values['camera'])}`,
    };
  },
  tts: (_graph, node) => ({ meta: `Audio · 00:42 · ${String(node.values['voice'])}` }),
};

export function canvasResultOf(graph: CanvasRunGraph, node: CanvasNode): CanvasResult | null {
  return PRODUCERS[node.type]?.(graph, node) ?? null;
}

function createNode(spec: NodeSpec): CanvasNode {
  const [id, type, x, y, overrides = {}] = spec;
  const defaults = Object.fromEntries(
    nodeDef(type).widgets.map((widget) => [widget.key, widget.value]),
  );
  return {
    id,
    type,
    x,
    y,
    title: NODE_TITLES[type],
    values: { ...defaults, ...overrides },
    enabled: true,
    collapsed: false,
    status: 'idle',
    progress: 0,
    dirty: true,
    error: null,
    result: null,
    versions: [],
    version: null,
  };
}

function createLinks(specs: LinkSpec[]): CanvasLink[] {
  return specs.map(([from, fromSlot, to, toSlot], index) => ({
    id: `l${index + 1}`,
    from: { node: from, slot: fromSlot },
    to: { node: to, slot: toSlot },
  }));
}

function seedVersions(graph: CanvasRunGraph, node: CanvasNode): void {
  const count = SEED_VERSIONS[node.id] ?? 0;
  const seed = Number(node.values['seed']);
  for (let index = 0; index < count; index++) {
    const values = { ...node.values, seed: seed - (count - 1 - index) };
    const result = canvasResultOf(graph, { ...node, values });
    if (result) {
      node.versions.push({ no: index + 1, at: SEED_VERSION_TIMES[index], result });
      node.version = index + 1;
      node.result = result;
    }
  }
}

function markDone(graph: CanvasRunGraph, ids: string[]): void {
  for (const id of ids) {
    const node = graph.nodes.find((item) => item.id === id);
    if (node) {
      node.result = canvasResultOf(graph, node);
      seedVersions(graph, node);
      graph.results.set(node.id, node.result);
      node.status = 'done';
      node.dirty = false;
    }
  }
}
function sceneGraph(): CanvasGraph {
  const nodes = SEED_NODES.map(createNode);
  const links = createLinks(SEED_LINKS);
  markDone({ nodes, links, results: new Map() }, SEED_DONE);
  return { nodes, links, groups: structuredClone(SEED_GROUPS) };
}

function afterModelLoss(node: CanvasNode): CanvasNode {
  const values =
    node.id === LOCAL_T2I_NODE ? { ...node.values, [ENGINE_KEY]: LOCAL_ENGINE } : node.values;
  return DIRTY_AFTER_MODEL_LOSS.includes(node.id) ? { ...node, values, dirty: true } : node;
}

function withoutModelLink(graph: CanvasGraph): CanvasGraph {
  return {
    ...graph,
    links: graph.links.filter((link) => link.id !== MODEL_LINK_ID),
    nodes: graph.nodes.map(afterModelLoss),
  };
}

export function canvasGraphFor(variant: CanvasVariant): CanvasGraph {
  const scene = sceneGraph();
  return variant === 'missing-input' ? withoutModelLink(scene) : scene;
}

interface HistorySpec {
  id: number;
  status: PipelineStatus;
  startedAt: string;
  finishedAt: string;
  nodes: string[];
  failed?: string;
}

const HISTORY_SPECS: HistorySpec[] = [
  {
    id: 9003,
    status: 'completed',
    startedAt: '2026-11-28T21:42:00Z',
    finishedAt: '2026-11-28T21:42:38Z',
    nodes: HISTORY_NODES,
  },
  {
    id: 9002,
    status: 'failed',
    startedAt: '2026-11-28T21:37:00Z',
    finishedAt: '2026-11-28T21:37:02Z',
    nodes: ['n6'],
    failed: 'n6',
  },
  {
    id: 9001,
    status: 'completed',
    startedAt: '2026-11-28T21:20:00Z',
    finishedAt: '2026-11-28T21:20:41Z',
    nodes: HISTORY_NODES,
  },
];

function historyTask(spec: HistorySpec, nodeId: string, index: number): PipelineTask {
  const failed = spec.failed === nodeId;
  return {
    id: index + 1,
    chapterId: nodeId,
    passage: null,
    segmentId: null,
    status: failed ? 'failed' : 'completed',
    progress: failed ? 0 : 100,
    error: failed ? MISSING_MODEL_ERROR : '',
    startedAt: spec.startedAt,
    finishedAt: spec.finishedAt,
  };
}

function historySnapshot(projectId: number, spec: HistorySpec): PipelineSnapshot {
  const tasks = spec.nodes.map((nodeId, index) => historyTask(spec, nodeId, index));
  const failed = tasks.filter((task) => task.status === 'failed').length;
  return {
    id: spec.id,
    novelId: null,
    projectId,
    kind: CANVAS_KIND,
    target: '',
    status: spec.status,
    total: tasks.length,
    done: tasks.length - failed,
    failed,
    createdAt: spec.startedAt,
    startedAt: spec.startedAt,
    finishedAt: spec.finishedAt,
    tasks,
  };
}

export function canvasHistory(projectId: number): PipelineSnapshot[] {
  return HISTORY_SPECS.map((spec) => historySnapshot(projectId, spec));
}
