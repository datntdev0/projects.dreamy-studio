// prettier-ignore
import { ArtRecipe, ArtRecipeKind, ArtRecipeKindDef, ArtRecipePatch, ArtStyle, ArtStylePatch } from './artstyle.models';

export const DEFAULT_ART_STYLE_ID = '2D_chinese_guofeng';

export const ART_STYLE_NAME_MAX = 60;

const PROMPT_TRAILING = /[\s,]+$/;

const VARIABLE_PATTERN = /\{\{\s*([\w.]+)\s*\}\}/g;

export const ART_RECIPE_KINDS: ArtRecipeKindDef[] = [
  {
    kind: 'sheet',
    icon: 'user',
    labelKey: 'artstyle.kind.sheet',
    hintKey: 'artstyle.kind.sheet.hint',
    variables: ['name', 'gender', 'age', 'role', 'appearance', 'personality'],
  },
  {
    kind: 'outfit',
    icon: 'shirt',
    labelKey: 'artstyle.kind.outfit',
    hintKey: 'artstyle.kind.outfit.hint',
    variables: ['name', 'gender', 'age', 'appearance', 'outfit', 'occasion'],
  },
  {
    kind: 'artifact',
    icon: 'cube',
    labelKey: 'artstyle.kind.artifact',
    hintKey: 'artstyle.kind.artifact.hint',
    variables: ['name', 'category', 'material', 'appearance', 'lore'],
  },
];

export function kindDef(kind: ArtRecipeKind): ArtRecipeKindDef {
  return ART_RECIPE_KINDS.find((item) => item.kind === kind) ?? ART_RECIPE_KINDS[0];
}

export function emptyRecipe(kind: ArtRecipeKind): ArtRecipe {
  return { kind, instruction: '', prefix: '', suffix: '', negative: '' };
}

export function recipeOf(style: ArtStyle, kind: ArtRecipeKind): ArtRecipe | null {
  return style.recipes.find((item) => item.kind === kind) ?? null;
}

export function isRecipeConfigured(recipe: ArtRecipe | null): boolean {
  return !!recipe && recipe.instruction.trim() !== '';
}

export function configuredCount(style: ArtStyle): number {
  return ART_RECIPE_KINDS.filter((def) => isRecipeConfigured(recipeOf(style, def.kind))).length;
}

export function isEditable(style: ArtStyle): boolean {
  return style.source === 'custom';
}

export function findStyle(styles: ArtStyle[], id: string | null): ArtStyle | null {
  return styles.find((item) => item.id === id) ?? null;
}

export function placeholdersOf(text: string): string[] {
  return [...text.matchAll(VARIABLE_PATTERN)].map((match) => match[1]);
}

export function unknownVariables(recipe: ArtRecipe): string[] {
  const allowed = kindDef(recipe.kind).variables;
  const text = [recipe.instruction, recipe.prefix, recipe.suffix, recipe.negative].join('\n');
  return [...new Set(placeholdersOf(text).filter((name) => !allowed.includes(name)))];
}

export function variableToken(name: string): string {
  return `{{${name}}}`;
}

export function insertAt(text: string, start: number, end: number, token: string): string {
  return text.slice(0, start) + token + text.slice(end);
}

export function withRecipe(style: ArtStyle, kind: ArtRecipeKind, patch: ArtRecipePatch): ArtStyle {
  const current = recipeOf(style, kind) ?? emptyRecipe(kind);
  const next = { ...current, ...patch };
  const others = style.recipes.filter((item) => item.kind !== kind);
  return { ...style, recipes: [...others, next] };
}

export function withoutRecipe(style: ArtStyle, kind: ArtRecipeKind): ArtStyle {
  return { ...style, recipes: style.recipes.filter((item) => item.kind !== kind) };
}

export function withPatch(style: ArtStyle, patch: ArtStylePatch): ArtStyle {
  return { ...style, ...patch };
}

export function copyRecipe(source: ArtRecipe, kind: ArtRecipeKind): ArtRecipe {
  return { ...source, kind };
}

export function parseTags(text: string): string[] {
  const tags = text.split(',').map((item) => item.trim().toLowerCase());
  return [...new Set(tags.filter((item) => item !== ''))];
}

export function uniqueName(styles: ArtStyle[], base: string): string {
  const names = new Set(styles.map((item) => item.name.toLowerCase()));
  if (!names.has(base.toLowerCase())) {
    return base;
  }
  let index = 2;
  while (names.has(`${base} ${index}`.toLowerCase())) {
    index++;
  }
  return `${base} ${index}`;
}

const SAMPLE_VALUES: Record<string, string> = {
  name: 'Lục Thanh Vân',
  gender: 'female',
  age: '19',
  role: 'main',
  appearance: 'long black hair tied with a jade pin, sharp phoenix eyes, slender build',
  personality: 'calm, proud, quietly protective',
  outfit: 'white layered hanfu with silver cloud embroidery, light blue sash',
  occasion: 'sect ceremony',
  category: 'sword',
  material: 'cold iron and white jade',
  lore: 'an heirloom blade that hums near spirit beasts',
};

export function sampleInput(kind: ArtRecipeKind): Record<string, string> {
  return Object.fromEntries(
    kindDef(kind).variables.map((name) => [name, SAMPLE_VALUES[name] ?? '']),
  );
}

export function previewKey(styleId: string, kind: ArtRecipeKind): string {
  return `${styleId}:${kind}`;
}

export function newStyleId(): string {
  return `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function blankStyle(name: string, at: string): ArtStyle {
  return {
    id: newStyleId(),
    name,
    description: '',
    source: 'custom',
    tags: [],
    recipes: [],
    updatedAt: at,
  };
}

export function duplicateOf(style: ArtStyle, name: string, at: string): ArtStyle {
  const recipes = style.recipes.map((item) => ({ ...item }));
  return {
    ...style,
    id: newStyleId(),
    name,
    source: 'custom',
    tags: [...style.tags],
    recipes,
    updatedAt: at,
  };
}

export function composePrompt(recipe: ArtRecipe | null, body: string): string {
  const negative = recipe?.negative.trim() ?? '';
  const avoid = negative ? `Avoid: ${negative}` : '';
  const parts = [recipe?.prefix ?? '', body, recipe?.suffix ?? '', avoid];
  return parts
    .map((item) => item.trim().replace(PROMPT_TRAILING, ''))
    .filter((item) => item !== '')
    .join(', ');
}

export function byName(left: ArtStyle, right: ArtStyle): number {
  return left.name.localeCompare(right.name);
}
