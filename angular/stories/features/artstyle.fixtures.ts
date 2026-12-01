import { ArtRecipe, ArtRecipeKind, ArtStyle } from '@features/artstyle/artstyle.models';

const UPDATED_AT = '2026-11-28T08:00:00Z';

export const WUXIA_INK_ID = 'custom-wuxia-ink';

function recipe(
  kind: ArtRecipeKind,
  instruction: string,
  frame: Partial<ArtRecipe> = {},
): ArtRecipe {
  return { kind, instruction, prefix: '', suffix: '', negative: '', ...frame };
}

const GUOFENG_SHEET = [
  'Write one English image prompt for a character design sheet of {{name}} ({{gender}}, {{age}}).',
  'Render in 2D Chinese guofeng anime style with clean cel shading and soft ink-wash accents.',
  'Show four views on a plain white background: front, side, back and upper body close-up.',
  'Translate {{appearance}} into concrete visual details (hair, face, build, accessories).',
  'Let {{personality}} shape the pose and expression only; never add text or watermarks.',
].join('\n');

const GUOFENG_OUTFIT = [
  'Write one English image prompt showing {{name}} wearing {{outfit}} for {{occasion}}.',
  'Keep the face, hair and body identical to the base character sheet: {{appearance}}.',
  'Use 2D guofeng anime style, full body, front and back views, plain white background.',
  'Describe fabric layers, embroidery and colors precisely.',
].join('\n');

const TRADITIONAL_SHEET = [
  'Write one English prompt for a 3D character turnaround of {{name}}, {{age}} year old {{gender}}.',
  'Style: realistic 3D render of traditional Chinese costume, soft studio lighting, neutral grey background.',
  'Front, side and back views in A-pose. Base the look on {{appearance}}.',
].join('\n');

const TRADITIONAL_OUTFIT = [
  'Write one English prompt for a 3D render of {{name}} in {{outfit}}, worn for {{occasion}}.',
  'Match the base model described by {{appearance}}. Full body, A-pose, studio lighting.',
].join('\n');

const TRADITIONAL_ARTIFACT = [
  'Write one English prompt for a 3D product render of {{name}}, a {{category}} made of {{material}}.',
  'Show it on a dark velvet stand with rim lighting. Hint at its story: {{lore}}.',
].join('\n');

const WUXIA_SHEET = [
  'Write one English prompt for an ink-wash wuxia character sheet of {{name}}.',
  'Monochrome sumi-e brushwork with a single accent color taken from {{appearance}}.',
  'Front, side and back views on rice paper texture.',
].join('\n');

const NEGATIVE = 'text, watermark, signature, extra limbs, deformed hands, blurry';

export const ART_STYLE_FIXTURES: ArtStyle[] = [
  {
    id: '2D_chinese_guofeng',
    name: 'Guofeng 2D',
    description:
      'Clean Chinese guofeng anime look with cel shading. Best for xianxia and wuxia novels.',
    source: 'preset',
    tags: ['2d', 'anime', 'guofeng'],
    recipes: [
      recipe('sheet', GUOFENG_SHEET, {
        prefix: 'character design sheet, character turnaround,',
        suffix: 'masterpiece, best quality, highly detailed',
        negative: NEGATIVE,
      }),
      recipe('outfit', GUOFENG_OUTFIT, { negative: NEGATIVE }),
    ],
    updatedAt: UPDATED_AT,
  },
  {
    id: '3D_chinese_traditional',
    name: 'Traditional 3D',
    description: 'Realistic 3D renders of traditional Chinese costume and props.',
    source: 'preset',
    tags: ['3d', 'realistic'],
    recipes: [
      recipe('sheet', TRADITIONAL_SHEET, { negative: NEGATIVE }),
      recipe('outfit', TRADITIONAL_OUTFIT, { negative: NEGATIVE }),
      recipe('artifact', TRADITIONAL_ARTIFACT),
    ],
    updatedAt: UPDATED_AT,
  },
  {
    id: WUXIA_INK_ID,
    name: 'Wuxia ink',
    description: 'Ink-wash sumi-e look for martial arts stories.',
    source: 'custom',
    tags: ['ink', 'wuxia'],
    recipes: [recipe('sheet', WUXIA_SHEET, { negative: NEGATIVE })],
    updatedAt: UPDATED_AT,
  },
];

export const IMPORTED_STYLE: ArtStyle = {
  id: 'custom-imported-pixel',
  name: 'Pixel hero',
  description: 'Imported from pixel-hero.dstyle.json',
  source: 'custom',
  tags: ['pixel'],
  recipes: [recipe('sheet', 'Write one prompt for a 32x32 pixel art sprite sheet of {{name}}.')],
  updatedAt: UPDATED_AT,
};

export const PREVIEW_PROMPTS: Record<ArtRecipeKind, string> = {
  sheet:
    'Lục Thanh Vân, 19 year old woman, 2D Chinese guofeng anime style, cel shading, soft ink-wash accents, long black hair tied with a jade pin, sharp phoenix eyes, slender build, calm proud expression, front view, side view, back view, upper body close-up, plain white background',
  outfit:
    'Lục Thanh Vân wearing a white layered hanfu with silver cloud embroidery and a light blue sash, sect ceremony, long black hair with jade pin, sharp phoenix eyes, 2D guofeng anime style, full body, front and back views, plain white background',
  artifact:
    'heirloom sword of cold iron and white jade, faint spirit glow along the blade, resting on a dark velvet stand, rim lighting, 3D product render, highly detailed',
};
