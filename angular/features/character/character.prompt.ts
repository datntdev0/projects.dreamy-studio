import { ArtRecipeKind } from '@features/artstyle/artstyle.models';

import { predText } from './character.knowledge';
import { Character, CharacterOutfit, KbCandidate } from './character.models';

export function recipeKindOf(outfit: CharacterOutfit): ArtRecipeKind {
  return outfit.base ? 'sheet' : 'outfit';
}

function appearanceOf(character: Character, profile: KbCandidate | null): string {
  const look = character.look.trim();
  return look || predText(profile?.looks ?? [], 'appearance');
}

function outfitTextOf(outfit: CharacterOutfit): string {
  return [outfit.name.trim(), outfit.desc.trim()].filter(Boolean).join(': ');
}

function profileOf(
  character: Character,
  profile: KbCandidate | null,
  roleLabel: string,
): Record<string, string> {
  const looks = profile?.looks ?? [];
  return {
    name: character.name,
    role: roleLabel,
    gender: predText(looks, 'gender'),
    age: predText(looks, 'age'),
    occupation: predText(looks, 'occupation'),
    appearance: appearanceOf(character, profile),
  };
}

export function promptInput(
  kind: ArtRecipeKind,
  character: Character,
  outfit: CharacterOutfit,
  profile: KbCandidate | null,
  roleLabel: string,
): Record<string, string> {
  const fields = profileOf(character, profile, roleLabel);
  if (kind === 'sheet') {
    return fields;
  }
  const { name, gender, age, appearance } = fields;
  return { name, gender, age, appearance, outfit: outfitTextOf(outfit) };
}
