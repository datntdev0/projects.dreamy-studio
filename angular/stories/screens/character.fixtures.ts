import { Character, CharacterBook, CharacterOutfit } from '@features/character/character.models';
import { CharacterRole, SheetVersion } from '@features/character/character.models';

import { sheetArt } from './character.art';

export const CHARACTER_PROJECT = 3;

const STYLE_ID = '2D_chinese_guofeng';

interface OutfitSeed {
  id: string;
  name: string;
  desc: string;
  sheet: boolean;
  versions?: number;
  prompt?: boolean;
}

interface CharacterSeed {
  id: string;
  name: string;
  kbId: string | null;
  role: CharacterRole;
  look: string;
  base: { id: string; sheet: boolean; prompt: boolean };
  outfits: OutfitSeed[];
}

const SEEDS: CharacterSeed[] = [
  {
    id: 'C1',
    name: 'Wren Aldous',
    kbId: 'E1',
    role: 'main',
    look: 'A woman around 30, lean and wiry. Angular wind-weathered face, steady resolute gaze, long dark hair tied back.',
    base: { id: 'O1', sheet: true, prompt: true },
    outfits: [
      {
        id: 'O2',
        name: 'Lamp keeper',
        desc: 'Heavy dark sea-teal wool coat, leather brown boots, carries a brass oil lantern.',
        sheet: true,
        versions: 3,
      },
      {
        id: 'O3',
        name: 'Night fog',
        desc: 'Long midnight blue hooded cloak against the sea fog, leather brown boots, brass lantern.',
        sheet: false,
      },
    ],
  },
  {
    id: 'C2',
    name: 'Maro Quill',
    kbId: 'E3',
    role: 'main',
    look: 'A thin, slender man in his forties. Long pale face, wary eyes, neatly combed grey-streaked hair.',
    base: { id: 'O4', sheet: false, prompt: true },
    outfits: [
      {
        id: 'O5',
        name: 'Harbor clerk',
        desc: 'Long grey coat over a charcoal waistcoat, a parchment beige ledger pressed to his chest.',
        sheet: true,
      },
    ],
  },
  {
    id: 'C3',
    name: 'Harbor master',
    kbId: null,
    role: 'extra',
    look: '',
    base: { id: 'O6', sheet: false, prompt: false },
    outfits: [{ id: 'O7', name: 'Main outfit', desc: '', sheet: false, prompt: false }],
  },
];

const BASE_WEAR = 'bare face, plain long traditional robe in one basic color, no patterns';

function fixturePrompt(name: string, look: string, base: boolean, wear: string): string {
  return [
    base
      ? 'character design sheet, character turnaround, Chinese guofeng anime style, cel shading,'
      : 'use the reference image as the base character, keep the face, body and pose the same,',
    `${name}, ${look || 'calm temperament'},`,
    `${base ? BASE_WEAR : wear || 'traditional costume'},`,
    'four views side by side: portrait close-up, front view, side view, back view,',
    'natural standing pose, solid moon-white background, even soft light, no text in the image',
  ].join('\n');
}

const VERSION_DATES = ['2026-11-03T09:12:00Z', '2026-11-04T16:40:00Z', '2026-11-05T18:24:00Z'];

function versionOf(
  seed: CharacterSeed,
  base: boolean,
  desc: string,
  prompt: string,
  no: number,
): SheetVersion {
  const art = {
    look: seed.look,
    outfit: desc,
    base,
    seed: seed.id.length + desc.length + no * 7,
  };
  return {
    no,
    path: sheetArt(art),
    source: 'generated',
    engine: no % 2 === 0 ? 'codex' : 'flow',
    prompt,
    reference: !base,
    at: VERSION_DATES[(no - 1) % VERSION_DATES.length],
  };
}

function versionsOf(
  seed: CharacterSeed,
  outfit: OutfitSeed,
  base: boolean,
  prompt: string,
): SheetVersion[] {
  const count = outfit.sheet ? (outfit.versions ?? 1) : 0;
  return Array.from({ length: count }, (_, index) =>
    versionOf(seed, base, outfit.desc, prompt, index + 1),
  );
}

function outfitOf(seed: CharacterSeed, outfit: OutfitSeed, base: boolean): CharacterOutfit {
  const prompt =
    outfit.prompt === false ? '' : fixturePrompt(seed.name, seed.look, base, outfit.desc);
  const versions = versionsOf(seed, outfit, base, prompt);
  return {
    id: outfit.id,
    name: outfit.name,
    base,
    desc: outfit.desc,
    prompt,
    versions,
    active: versions.length > 0 ? versions[versions.length - 1].no : null,
  };
}

function characterOf(seed: CharacterSeed): Character {
  const base: OutfitSeed = {
    id: seed.base.id,
    name: '',
    desc: '',
    sheet: seed.base.sheet,
    prompt: seed.base.prompt,
  };
  return {
    id: seed.id,
    name: seed.name,
    kbId: seed.kbId,
    role: seed.role,
    look: seed.look,
    outfits: [
      outfitOf(seed, base, true),
      ...seed.outfits.map((item) => outfitOf(seed, item, false)),
    ],
  };
}

export function seedCharacterBooks(): Record<number, CharacterBook> {
  const book: CharacterBook = {
    engine: 'flow',
    style: STYLE_ID,
    characters: SEEDS.map(characterOf),
    seq: 20,
  };
  return { [CHARACTER_PROJECT]: book };
}
