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

const CHARACTER_SHEET = `Character design sheet, horizontal 3:2, pure white background, clean layout with clear spacing.
Left: close-up head portrait.
Right: full-body turnaround — front view, 90-degree side view, back view — all three views
same height and proportion, neutral standing pose, arms relaxed at sides.`;

const SHEET_STYLE = 'Style: {{style}}.';

const SHEET_AVOID =
  'Avoid: watermark, text artifacts, blur, extra fingers, inconsistent details between views{{style.avoid}}.';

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
${SHEET_STYLE}
${SHEET_AVOID}`,
  'lookbook.character.outfit': `Use the attached base look image (Image 1) as the reference: keep the same face, hairstyle,
body proportions and sheet layout, then dress the character in the outfit below.
${CHARACTER_SHEET}
Character: {{entry.name}}. {{entry.description}}
Outfit: {{variant.name}}.
Keep outfit, colors, proportions and details identical across all views.
${SHEET_STYLE}
${SHEET_AVOID}`,
  'lookbook.location.base': `Clean black ink lineart sketch on plain white paper, no color, no shading, no fills.
Architectural concept sketch with clear construction lines and perspective, wide establishing shot.
Place: {{entry.name}}. {{entry.description}}
Avoid: people, text, watermark, color, shading.`,
  'lookbook.location.variant': `Use the attached lineart sketch (Image 1) as the reference: keep exactly the same layout,
structures, perspective and composition, then paint it as finished environment concept art.
Place: {{entry.name}}. {{entry.description}}
Variant: {{variant.name}} — apply its colors, lighting, weather and time of day.
Style: {{style}}. Environment concept art, wide establishing shot.
Avoid: people, text, watermark, changed layout{{style.avoid}}.`,
  'lookbook.artifact': `Prop design sheet, clean light gray background, front, back and 3/4 views plus a detail close-up.
Object: {{entry.name}}. {{entry.description}}
Variant: {{variant.name}}.
Style: {{style}}.
Avoid: readable text, watermark, hands, people{{style.avoid}}.`,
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

export interface StoredStyle {
  id: string;
  name: string;
  text: string;
  avoid: string;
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
