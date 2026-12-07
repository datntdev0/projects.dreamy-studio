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

export const PROMPT_KINDS: PromptKindDef[] = [
  {
    id: 'storyboard.sheet',
    module: 'storyboard',
    icon: 'grid',
    labelKey: 'prompts.kind.storyboard.sheet',
    referencesKey: 'prompts.refs.storyboard.sheet',
    variables: [
      ...SCENE_VARIABLES,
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
      ...SCENE_VARIABLES,
      { key: 'frame.no', labelKey: 'prompts.var.frame.no', sample: '2' },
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
    variables: ENTRY_VARIABLES,
  },
  {
    id: 'lookbook.character.outfit',
    module: 'lookbook',
    icon: 'shirt',
    labelKey: 'prompts.kind.lookbook.character.outfit',
    referencesKey: 'prompts.refs.lookbook.base',
    variables: [...ENTRY_VARIABLES, VARIANT_VARIABLE],
  },
  {
    id: 'lookbook.location.base',
    module: 'lookbook',
    icon: 'globe',
    labelKey: 'prompts.kind.lookbook.location.base',
    referencesKey: 'prompts.refs.none',
    variables: ENTRY_VARIABLES,
  },
  {
    id: 'lookbook.location.variant',
    module: 'lookbook',
    icon: 'layers',
    labelKey: 'prompts.kind.lookbook.location.variant',
    referencesKey: 'prompts.refs.lookbook.base',
    variables: [...ENTRY_VARIABLES, VARIANT_VARIABLE],
  },
  {
    id: 'lookbook.artifact',
    module: 'lookbook',
    icon: 'cube',
    labelKey: 'prompts.kind.lookbook.artifact',
    referencesKey: 'prompts.refs.none',
    variables: [...ENTRY_VARIABLES, VARIANT_VARIABLE],
  },
];

const CHARACTER_SHEET = `Character design sheet, horizontal 3:2, pure white background, clean layout with clear spacing.
Left: close-up head portrait.
Right: full-body turnaround — front view, 90-degree side view, back view — all three views
same height and proportion, neutral standing pose, arms relaxed at sides.`;

const XIANXIA_STYLE = 'Style: Chinese xianxia anime concept art, clean line art, soft flat colors.';

const SHEET_AVOID =
  'Avoid: watermark, text artifacts, blur, extra fingers, inconsistent details between views.';

const DEFAULT_BODIES: Record<PromptKindId, string> = {
  'storyboard.sheet': `Create a storyboard on the 3x3 grid layout of Image 1. Keep the grid borders, panel size and order
(left to right, top to bottom) exactly as Image 1.
Draw every character as the simple lineart figure from Image 2: same body proportions and line style,
no facial details, no clothing, no hair. Each character is filled with one unique flat color and keeps
that color in every panel.
Character colors:
{{characters}}
Scene description:
{{scene.description}}
Break the scene description into at most {{panels.max}} sequential shots, one shot per panel,
following the story order from panel 1. Pick the shot type and camera angle that tell each beat best.
Use only as many panels as the scene needs; leave every unused panel plain white inside its borders.
Rough sketch quality, monochrome lineart backgrounds, clear silhouettes and staging,
consistent character scale across panels, small panel number at the top-left corner of each drawn panel.
Avoid: detailed rendering, realistic faces, shading, text other than panel numbers,
swapped or mixed character colors, characters crossing panel borders.`,
  'storyboard.hifi': `Create a high-fidelity image based on Image 1 (storyboard frame {{frame.no}}).
Keep exactly the composition, camera angle, framing, character positions, poses and scale from Image 1.
Replace each colored figure with the matching character from the character sheets:
{{characters.mapping}}
Each character must match their character sheet exactly: face, hairstyle, outfit, colors, props, proportions.
Scene: {{scene.description}}
Art style: follow the art style of the character sheets, applied consistently to characters and background.
Aspect ratio: {{aspect}}. Single image, no panel borders.
Avoid: leftover colored figures or flat-color silhouettes, lineart sketch look, panel numbers, text,
watermark, mixing features between characters, changed outfits, extra characters, extra fingers.`,
  'lookbook.character.base': `${CHARACTER_SHEET}
Base look: plain white fitted short-sleeve top and plain white knee-length shorts, barefoot,
no accessories, no hair ornaments, no patterns.
Character: {{entry.name}}. {{entry.description}}
Keep face, hairstyle, colors and proportions identical across all views.
${XIANXIA_STYLE}
${SHEET_AVOID}`,
  'lookbook.character.outfit': `Use the attached base look image (Image 1) as the reference: keep the same face, hairstyle,
body proportions and sheet layout, then dress the character in the outfit below.
${CHARACTER_SHEET}
Character: {{entry.name}}. {{entry.description}}
Outfit: {{variant.name}}.
Keep outfit, colors, proportions and details identical across all views.
${XIANXIA_STYLE}
${SHEET_AVOID}`,
  'lookbook.location.base': `Clean black ink lineart sketch on plain white paper, no color, no shading, no fills.
Architectural concept sketch with clear construction lines and perspective, wide establishing shot.
Place: {{entry.name}}. {{entry.description}}
Avoid: people, text, watermark, color, shading.`,
  'lookbook.location.variant': `Use the attached lineart sketch (Image 1) as the reference: keep exactly the same layout,
structures, perspective and composition, then paint it as finished environment concept art.
Place: {{entry.name}}. {{entry.description}}
Variant: {{variant.name}} — apply its colors, lighting, weather and time of day.
Style: Chinese xianxia fantasy, painterly anime background, wide establishing shot.
Avoid: people, text, watermark, changed layout.`,
  'lookbook.artifact': `Prop design sheet, clean light gray background, front, back and 3/4 views plus a detail close-up.
Object: {{entry.name}}. {{entry.description}}
Variant: {{variant.name}}.
Style: Chinese xianxia fantasy anime concept art.
Avoid: readable text, watermark, hands, people.`,
};

export const DEFAULT_TEMPLATE_PREFIX = 'default:';

export function defaultTemplateId(kind: PromptKindId): string {
  return `${DEFAULT_TEMPLATE_PREFIX}${kind}`;
}

export function defaultTemplate(kind: PromptKindId): PromptTemplate {
  return {
    id: defaultTemplateId(kind),
    kind,
    name: 'Default',
    body: DEFAULT_BODIES[kind],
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

export interface PromptTemplatesFile {
  format: string;
  version: number;
  templates: StoredPrompt[];
  active: Partial<Record<PromptKindId, string>>;
}

export const PROMPT_FILE_FORMAT = 'dreamy-prompts';
export const PROMPT_FILE_VERSION = 1;
