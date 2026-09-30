import { LanguageKey } from '@shared/language/language.models';

export type PromptModuleId = 'storyboard' | 'lookbook';

export type PromptKindId =
  | 'storyboard.sheet'
  | 'storyboard.hifi'
  | 'lookbook.character.base'
  | 'lookbook.character.outfit'
  | 'lookbook.location.base'
  | 'lookbook.location.variant'
  | 'lookbook.artifact';

export type PromptValues = Partial<Record<string, string>>;

export interface PromptStyle {
  id: string;
  name: string;
  text: string;
  avoid: string;
  builtin: boolean;
}

export interface BuiltinStyleDef {
  id: string;
  labelKey: LanguageKey;
  text: string;
  avoid: string;
}

export interface PromptVariable {
  key: string;
  labelKey: LanguageKey;
  sample: string;
}

export interface PromptKindDef {
  id: PromptKindId;
  module: PromptModuleId;
  icon: string;
  labelKey: LanguageKey;
  referencesKey: LanguageKey;
  variables: PromptVariable[];
}

export interface PromptTemplate {
  id: string;
  kind: PromptKindId;
  name: string;
  body: string;
  builtin: boolean;
}

const VARIABLE_PATTERN = /\{\{\s*([\w.]+)\s*\}\}/g;

const ENTRY_VARIABLES: PromptVariable[] = [
  { key: 'entry.name', labelKey: 'prompts.var.entry.name', sample: 'Lăng Vũ' },
  {
    key: 'entry.description',
    labelKey: 'prompts.var.entry.description',
    sample: 'Mặc một thân hắc y, diện mạo anh tuấn, khí chất phi phàm. Tóc đen dài búi cao.',
  },
  { key: 'entry.group', labelKey: 'prompts.var.entry.group', sample: 'Nhân vật chính' },
];

const VARIANT_VARIABLE: PromptVariable = {
  key: 'variant.name',
  labelKey: 'prompts.var.variant.name',
  sample: 'Hắc y',
};

const SCENE_VARIABLES: PromptVariable[] = [
  { key: 'scene.title', labelKey: 'prompts.var.scene.title', sample: 'Arrival on the quay' },
  {
    key: 'scene.description',
    labelKey: 'prompts.var.scene.description',
    sample: 'The night ferry noses against the quay. Maro Quill steps off with a ledger.',
  },
];

export const DEFAULT_STYLE_ID = 'xianxia-anime';

const SAMPLE_STYLE_ID = 'donghua-3d';

export const BUILTIN_STYLES: BuiltinStyleDef[] = [
  {
    id: 'anime',
    labelKey: 'styles.builtin.anime',
    text: 'Japanese anime, cel-shading, clean line art, flat bright colors',
    avoid: '',
  },
  {
    id: DEFAULT_STYLE_ID,
    labelKey: 'styles.builtin.xianxia-anime',
    text: 'Chinese xianxia anime concept art, clean line art, soft flat colors',
    avoid: '',
  },
  {
    id: 'chibi-2d',
    labelKey: 'styles.builtin.chibi-2d',
    text: 'Chibi style 2D illustration, 2-head-tall proportions, cute rounded shapes, clean line art, flat pastel colors',
    avoid: '',
  },
  {
    id: 'chibi-3d',
    labelKey: 'styles.builtin.chibi-3d',
    text: 'Chibi style 3D render, 2-head-tall proportions, cute rounded shapes, soft studio lighting, pastel colors, vinyl toy look',
    avoid: '2D flat look, realistic proportions',
  },
  {
    id: SAMPLE_STYLE_ID,
    labelKey: 'styles.builtin.donghua-3d',
    text: 'Chinese 3D donghua style, xianxia aesthetic, stylized semi-realistic 3D render, porcelain skin, flowing layered hanfu with silk details, cinematic rim lighting, rich saturated colors, Unreal Engine quality',
    avoid: 'photorealistic photo look, 2D flat anime look',
  },
  {
    id: 'cartoon-3d',
    labelKey: 'styles.builtin.cartoon-3d',
    text: '3D cartoon render, Pixar-style, soft global illumination, detailed materials',
    avoid: '',
  },
];

export function builtinStyleDef(id: string): BuiltinStyleDef {
  return (
    BUILTIN_STYLES.find((def) => def.id === id) ??
    BUILTIN_STYLES.find((def) => def.id === DEFAULT_STYLE_ID) ??
    BUILTIN_STYLES[0]
  );
}

export function styleValues(style: Pick<PromptStyle, 'text' | 'avoid'>): PromptValues {
  return {
    style: style.text,
    'style.avoid': style.avoid ? `, ${style.avoid}` : '',
  };
}

const SAMPLE_STYLE_VALUES = styleValues(builtinStyleDef(SAMPLE_STYLE_ID));

const STYLE_VARIABLES: PromptVariable[] = [
  { key: 'style', labelKey: 'prompts.var.style', sample: SAMPLE_STYLE_VALUES['style'] ?? '' },
  {
    key: 'style.avoid',
    labelKey: 'prompts.var.style.avoid',
    sample: SAMPLE_STYLE_VALUES['style.avoid'] ?? '',
  },
];

const LOOKBOOK_VARIABLES: PromptVariable[] = [...ENTRY_VARIABLES, ...STYLE_VARIABLES];

export const PROMPT_KINDS: PromptKindDef[] = [
  {
    id: 'storyboard.sheet',
    module: 'storyboard',
    icon: 'grid',
    labelKey: 'prompts.kind.storyboard.sheet',
    referencesKey: 'prompts.refs.storyboard.sheet',
    variables: [
      ...SCENE_VARIABLES,
      { key: 'scene.location', labelKey: 'prompts.var.scene.location', sample: 'Harbour quay' },
      {
        key: 'location.reference',
        labelKey: 'prompts.var.location.reference',
        sample: 'Use Image 3 as the location reference: redraw its architecture…',
      },
      {
        key: 'characters',
        labelKey: 'prompts.var.characters',
        sample: '- Maro Quill: orange\n- Wren Aldous: purple',
      },
      { key: 'panels.max', labelKey: 'prompts.var.panels.max', sample: '9' },
    ],
  },
  {
    id: 'storyboard.hifi',
    module: 'storyboard',
    icon: 'image',
    labelKey: 'prompts.kind.storyboard.hifi',
    referencesKey: 'prompts.refs.storyboard.hifi',
    variables: [
      SCENE_VARIABLES[0],
      { key: 'frame.no', labelKey: 'prompts.var.frame.no', sample: '2' },
      {
        key: 'frame.beat',
        labelKey: 'prompts.var.frame.beat',
        sample: 'Medium shot. Maro steps back, eyes wide with shock, hand raised to his chest.',
      },
      {
        key: 'characters.mapping',
        labelKey: 'prompts.var.characters.mapping',
        sample: '- orange figure → Maro Quill from Image 2',
      },
      { key: 'aspect', labelKey: 'prompts.var.aspect', sample: '16:9' },
    ],
  },
  {
    id: 'lookbook.character.base',
    module: 'lookbook',
    icon: 'user',
    labelKey: 'prompts.kind.lookbook.character.base',
    referencesKey: 'prompts.refs.none',
    variables: LOOKBOOK_VARIABLES,
  },
  {
    id: 'lookbook.character.outfit',
    module: 'lookbook',
    icon: 'shirt',
    labelKey: 'prompts.kind.lookbook.character.outfit',
    referencesKey: 'prompts.refs.lookbook.base',
    variables: [...LOOKBOOK_VARIABLES, VARIANT_VARIABLE],
  },
  {
    id: 'lookbook.location.base',
    module: 'lookbook',
    icon: 'globe',
    labelKey: 'prompts.kind.lookbook.location.base',
    referencesKey: 'prompts.refs.none',
    variables: LOOKBOOK_VARIABLES,
  },
  {
    id: 'lookbook.location.variant',
    module: 'lookbook',
    icon: 'layers',
    labelKey: 'prompts.kind.lookbook.location.variant',
    referencesKey: 'prompts.refs.lookbook.base',
    variables: [...LOOKBOOK_VARIABLES, VARIANT_VARIABLE],
  },
  {
    id: 'lookbook.artifact',
    module: 'lookbook',
    icon: 'cube',
    labelKey: 'prompts.kind.lookbook.artifact',
    referencesKey: 'prompts.refs.none',
    variables: [...LOOKBOOK_VARIABLES, VARIANT_VARIABLE],
  },
];

export const DEFAULT_TEMPLATE_PREFIX = 'default:';

export function defaultTemplateId(kind: PromptKindId): string {
  return `${DEFAULT_TEMPLATE_PREFIX}${kind}`;
}

export function defaultTemplate(kind: PromptKindId, body: string): PromptTemplate {
  return {
    id: defaultTemplateId(kind),
    kind,
    name: 'Default',
    body,
    builtin: true,
  };
}

export function promptKind(kind: PromptKindId): PromptKindDef {
  return PROMPT_KINDS.find((def) => def.id === kind) ?? PROMPT_KINDS[0];
}

export function promptKindsOf(module: PromptModuleId): PromptKindDef[] {
  return PROMPT_KINDS.filter((def) => def.module === module);
}

export function variableToken(key: string): string {
  return `{{${key}}}`;
}

export function sampleValues(kind: PromptKindId): PromptValues {
  return Object.fromEntries(promptKind(kind).variables.map((item) => [item.key, item.sample]));
}

export function interpolate(body: string, values: PromptValues): string {
  return body.replace(VARIABLE_PATTERN, (token: string, key: string) => values[key] ?? token);
}

export function unknownVariables(kind: PromptKindId, body: string): string[] {
  const known = new Set(promptKind(kind).variables.map((item) => item.key));
  const used = [...body.matchAll(VARIABLE_PATTERN)].map((match) => match[1]);
  return [...new Set(used)].filter((key) => !known.has(key));
}

export interface StoredPrompt {
  id: string;
  kind: PromptKindId;
  name: string;
  body: string;
}

export interface StoredStyle {
  id: string;
  name: string;
  text: string;
  avoid: string;
}

export interface PromptDefault {
  kind: PromptKindId;
  body: string;
}

export interface PromptTemplatesFile {
  format: string;
  version: number;
  templates: StoredPrompt[];
  active: Partial<Record<PromptKindId, string>>;
  styles: StoredStyle[];
}

export const PROMPT_FILE_FORMAT = 'dreamy-prompts';
export const PROMPT_FILE_VERSION = 1;
