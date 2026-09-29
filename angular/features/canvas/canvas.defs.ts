import { CanvasCondition, CanvasNodeCategory, CanvasNodeDef } from './canvas.models';
import { CanvasResourceSource, CanvasSlotDef, CanvasSocketType } from './canvas.models';
import { CanvasWidgetDef } from './canvas.models';

interface NodeShape {
  inputs?: CanvasSlotDef[];
  outputs?: CanvasSlotDef[];
  widgets?: CanvasWidgetDef[];
}

export const ENGINE_KEY = 'engine';
export const FLOW_ENGINE = 'google-flow';
export const GPT_ENGINE = 'chatgpt';
export const LOCAL_ENGINE = 'local';
export const FLOW_SESSION_ID = 'google-flow';

const NODE_WIDTH = 280;
const IMAGE_LIMIT = 5;
const ON_FLOW: CanvasCondition = { key: ENGINE_KEY, values: [FLOW_ENGINE] };
const ON_GPT: CanvasCondition = { key: ENGINE_KEY, values: [GPT_ENGINE] };
const ON_REMOTE: CanvasCondition = { key: ENGINE_KEY, values: [FLOW_ENGINE, GPT_ENGINE] };
const ON_LOCAL: CanvasCondition = { key: ENGINE_KEY, values: [LOCAL_ENGINE] };

function required(name: string, type: CanvasSocketType): CanvasSlotDef {
  return { name, type };
}

function optional(name: string, type: CanvasSocketType): CanvasSlotDef {
  return { name, type, optional: true };
}

function combo(key: string, options: string[], value: string): CanvasWidgetDef {
  return { key, type: 'combo', value, options };
}

function num(
  key: string,
  value: number,
  range: { min: number; max: number; step: number; precision: number },
): CanvasWidgetDef {
  return { key, type: 'num', value, ...range };
}

function resource(key: string, source: CanvasResourceSource): CanvasWidgetDef {
  return { key, type: 'resource', value: '', source };
}

function text(key: string, value: string): CanvasWidgetDef {
  return { key, type: 'text', value };
}

function promptText(key: string): CanvasWidgetDef {
  return { key, type: 'text', value: '', source: 'prompt' };
}

function visibleWhen(condition: CanvasCondition, widgets: CanvasWidgetDef[]): CanvasWidgetDef[] {
  return widgets.map((widget) => ({ ...widget, visibleWhen: condition }));
}

function many(name: string, type: CanvasSocketType, limit: number): CanvasSlotDef {
  return { name, type, optional: true, limit };
}

function nodeDef(type: string, category: CanvasNodeCategory, shape: NodeShape): CanvasNodeDef {
  return {
    type,
    titleKey: `canvas.node.${type}`,
    descKey: `canvas.node.${type}.desc`,
    category,
    width: NODE_WIDTH,
    inputs: shape.inputs ?? [],
    outputs: shape.outputs ?? [],
    widgets: shape.widgets ?? [],
  };
}

export const CANVAS_NODE_DEFS: CanvasNodeDef[] = [
  nodeDef('model', 'input', {
    outputs: [required('model', 'MODEL')],
    widgets: [
      combo(
        'checkpoint',
        ['sdxl-dreamy-v2.safetensors', 'flux1-dev-fp8.safetensors', 'juggernaut-xl-v9.safetensors'],
        'sdxl-dreamy-v2.safetensors',
      ),
      combo('lora', ['none', 'harrowmere-style-v1', 'ink-wash-v3'], 'harrowmere-style-v1'),
      num('lora_strength', 0.8, { min: 0, max: 2, step: 0.05, precision: 2 }),
    ],
  }),
  nodeDef('prompttext', 'input', {
    outputs: [required('text', 'TEXT')],
    widgets: [promptText('text')],
  }),
  nodeDef('character', 'input', {
    outputs: [required('character', 'IMAGE')],
    widgets: [
      combo('character', ['Elias Wren', 'Maro Quill'], 'Elias Wren'),
      num('weight', 0.75, { min: 0, max: 1.5, step: 0.05, precision: 2 }),
    ],
  }),
  nodeDef('libimage', 'input', {
    outputs: [required('image', 'IMAGE')],
    widgets: [resource('asset', 'image')],
  }),
  nodeDef('projimage', 'input', {
    outputs: [required('image', 'IMAGE')],
    widgets: [resource('asset', 'project')],
  }),
  nodeDef('t2i', 'generate', {
    inputs: [
      { ...required('model', 'MODEL'), optionalWhen: ON_REMOTE },
      required('prompt', 'TEXT'),
      many('image', 'IMAGE', IMAGE_LIMIT),
    ],
    outputs: [required('image', 'IMAGE')],
    widgets: [
      combo(ENGINE_KEY, [FLOW_ENGINE, GPT_ENGINE, LOCAL_ENGINE], FLOW_ENGINE),
      ...visibleWhen(ON_FLOW, [
        combo('flowModel', ['nb-2.1', 'nb-pro', 'nb-2-lite'], 'nb-2.1'),
        combo('aspect', ['16:9', '4:3', '1:1', '3:4', '9:16'], '16:9'),
      ]),
      ...visibleWhen(ON_GPT, [combo('gptAspect', ['1:1', '3:2', '2:3'], '1:1')]),
      ...visibleWhen(ON_LOCAL, [
        num('seed', 482117, { min: 0, max: 999999999, step: 1, precision: 0 }),
        combo('control_after_run', ['fixed', 'increment', 'randomize'], 'fixed'),
        num('steps', 28, { min: 1, max: 80, step: 1, precision: 0 }),
        num('cfg', 6.5, { min: 1, max: 20, step: 0.5, precision: 1 }),
        combo('sampler', ['euler', 'euler_ancestral', 'dpmpp_2m', 'dpmpp_sde'], 'dpmpp_2m'),
        combo('scheduler', ['normal', 'karras', 'sgm_uniform'], 'karras'),
        combo('size', ['1344×768', '1024×1024', '768×1344'], '1344×768'),
        num('denoise', 1, { min: 0, max: 1, step: 0.05, precision: 2 }),
      ]),
    ],
  }),
  nodeDef('upscale', 'transform', {
    inputs: [required('image', 'IMAGE')],
    outputs: [required('image', 'IMAGE')],
    widgets: [
      combo('model', ['4x-UltraSharp', 'RealESRGAN-x2'], '4x-UltraSharp'),
      combo('factor', ['2×', '4×'], '2×'),
    ],
  }),
  nodeDef('i2v', 'generate', {
    inputs: [required('image', 'IMAGE'), optional('motion', 'TEXT'), optional('audio', 'AUDIO')],
    outputs: [required('video', 'VIDEO')],
    widgets: [
      num('duration', 6, { min: 1, max: 20, step: 0.5, precision: 1 }),
      combo('fps', ['24', '30'], '24'),
      combo('camera', ['static', 'slow push-in', 'pan left', 'orbit'], 'slow push-in'),
      num('motion_strength', 0.6, { min: 0, max: 1, step: 0.05, precision: 2 }),
    ],
  }),
  nodeDef('tts', 'generate', {
    inputs: [required('text', 'TEXT')],
    outputs: [required('audio', 'AUDIO')],
    widgets: [
      resource('voice', 'voice'),
      num('speed', 1, { min: 0.5, max: 2, step: 0.05, precision: 2 }),
    ],
  }),
  nodeDef('note', 'util', { widgets: [text('text', '')] }),
];

export const CANVAS_CATEGORIES: { id: CanvasNodeCategory; labelKey: string }[] = [
  { id: 'input', labelKey: 'canvas.category.input' },
  { id: 'generate', labelKey: 'canvas.category.generate' },
  { id: 'transform', labelKey: 'canvas.category.transform' },
  { id: 'util', labelKey: 'canvas.category.util' },
];

export const CANVAS_SOCKET_TYPES: CanvasSocketType[] = ['TEXT', 'IMAGE', 'AUDIO', 'VIDEO', 'MODEL'];
