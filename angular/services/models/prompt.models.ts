import { LanguageKey } from '@shared/language/language.models';

export type PromptModuleId = 'lookbook';

export type PromptKindId =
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
  text: string;
  avoid: string;
}

export interface BuiltinStyles {
  defaultId: string;
  styles: BuiltinStyleDef[];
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

const VARIANT_VARIABLES: PromptVariable[] = [
  { key: 'variant.name', labelKey: 'prompts.var.variant.name', sample: 'Hắc y' },
  {
    key: 'variant.description',
    labelKey: 'prompts.var.variant.description',
    sample: 'Hắc bào gấm đen thêu mây bạc, đai lưng da đen, giày vải đen',
  },
];

const SAMPLE_STYLE_VALUES: PromptValues = {
  style:
    'Chinese 3D donghua style, xianxia aesthetic, stylized semi-realistic 3D render, cinematic rim lighting, rich saturated colors',
  'style.avoid': ', photorealistic photo look, 2D flat anime look',
};

export function builtinStyleLabelKey(id: string): LanguageKey {
  return `styles.builtin.${id}` as LanguageKey;
}

export function styleValues(style: Pick<PromptStyle, 'text' | 'avoid'>): PromptValues {
  return {
    style: style.text,
    'style.avoid': style.avoid ? `, ${style.avoid}` : '',
  };
}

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
    variables: [...LOOKBOOK_VARIABLES, ...VARIANT_VARIABLES],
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
    variables: [...LOOKBOOK_VARIABLES, ...VARIANT_VARIABLES],
  },
  {
    id: 'lookbook.artifact',
    module: 'lookbook',
    icon: 'cube',
    labelKey: 'prompts.kind.lookbook.artifact',
    referencesKey: 'prompts.refs.none',
    variables: [...LOOKBOOK_VARIABLES, ...VARIANT_VARIABLES],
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
