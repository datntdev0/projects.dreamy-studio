import { LanguageKey } from '@shared/language/language.models';

export type ArtStyleSource = 'preset' | 'custom';

export type ArtRecipeKind = 'sheet' | 'outfit' | 'artifact';

export type ArtStyleTab = 'overview' | ArtRecipeKind;

export interface ArtRecipe {
  kind: ArtRecipeKind;
  instruction: string;
  prefix: string;
  suffix: string;
  negative: string;
}

export interface ArtStyle {
  id: string;
  name: string;
  description: string;
  source: ArtStyleSource;
  tags: string[];
  recipes: ArtRecipe[];
  updatedAt: string;
}

export type ArtRecipePatch = Partial<Omit<ArtRecipe, 'kind'>>;

export type ArtStylePatch = Partial<Pick<ArtStyle, 'name' | 'description' | 'tags'>>;

export interface ArtRecipeKindDef {
  kind: ArtRecipeKind;
  icon: string;
  labelKey: LanguageKey;
  hintKey: LanguageKey;
  variables: string[];
}

export interface ArtGenerateRequest {
  styleId: string;
  kind: ArtRecipeKind;
  input: Record<string, string>;
}

export interface ArtGenerateResult {
  prompt: string;
  provider: string;
}

export type ArtPreviewState = 'idle' | 'running' | 'done' | 'error';

export interface ArtPreview {
  state: ArtPreviewState;
  result: ArtGenerateResult | null;
  error: string;
}
