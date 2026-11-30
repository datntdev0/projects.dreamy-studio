import { LanguageKey } from '@shared/language/language.models';

// prettier-ignore
import { Character, CharacterBook, CharacterOutfit, CharacterProgress, CharacterProviderDef, CharacterRoleDef, CharacterRoleGroup, CharacterStyleDef, CharacterStyleId, CharacterView, KbCandidate, SheetFile, SheetRef, SheetTarget, SheetVersion } from './character.models';

export const BASE_OUTFIT_TEXT =
  'a plain short-sleeved white t-shirt and plain white shorts, barefoot, no accessories';

export const SHEET_LAYOUT =
  'Single wide character design sheet, four views side by side: front full body, back full body, side profile full body, three-quarter upper body. Plain grey background, no text.';

export const PROMPT_TEMPLATE: string[] = [
  '{style}',
  'Character design sheet of {name}',
  '{look}',
  'Wearing {outfit}',
  SHEET_LAYOUT,
];

const PLACEHOLDER = /\{(\w+)\}/g;

export const CHARACTER_STYLES: CharacterStyleDef[] = [
  {
    id: 'oil',
    labelKey: 'character.style.oil',
    text: 'oil painting, heavy impasto, chiaroscuro, desaturated blues, warm lamplight accents',
  },
  {
    id: 'concept',
    labelKey: 'character.style.concept',
    text: 'semi-realistic character concept art, clean line, soft painterly shading, muted palette',
  },
  {
    id: 'anime',
    labelKey: 'character.style.anime',
    text: 'anime character design, cel shading, clean line art, flat colors',
  },
  {
    id: 'storybook',
    labelKey: 'character.style.storybook',
    text: 'watercolor storybook illustration, soft edges, paper texture, gentle colors',
  },
];

export const CHARACTER_PROVIDERS: CharacterProviderDef[] = [
  { id: 'gemini', labelKey: 'character.provider.gemini', available: true },
  { id: 'comfy', labelKey: 'character.provider.comfy', available: true },
  { id: 'codex', labelKey: 'character.provider.codex', available: false },
];

export const CHARACTER_ROLES: CharacterRoleDef[] = [
  { id: 'main', labelKey: 'character.role.main' },
  { id: 'support', labelKey: 'character.role.support' },
  { id: 'extra', labelKey: 'character.role.extra' },
];

export const CHARACTER_VIEWS: LanguageKey[] = [
  'character.view.front',
  'character.view.back',
  'character.view.side',
  'character.view.upper',
];

export const EMPTY_VIEW: CharacterView = { characterId: null, outfitId: null, focus: null };

export function emptyBook(): CharacterBook {
  return { provider: 'gemini', characters: [], seq: 0 };
}

export function normalizedBook(book: Partial<CharacterBook> | null): CharacterBook {
  const base = emptyBook();
  return {
    provider: book?.provider ?? base.provider,
    characters: book?.characters ?? [],
    seq: book?.seq ?? base.seq,
  };
}

export function styleDef(id: CharacterStyleId): CharacterStyleDef {
  return CHARACTER_STYLES.find((style) => style.id === id) ?? CHARACTER_STYLES[0];
}

export function sheetKey(ref: SheetRef): string {
  return `${ref.characterId}:${ref.outfitId}`;
}

export function hasPrompt(outfit: CharacterOutfit): boolean {
  return outfit.prompt.trim().length > 0;
}

export function readyCount(character: Character): number {
  return character.outfits.filter((outfit) => activeSheet(outfit) !== null).length;
}

export function isReady(character: Character): boolean {
  return readyCount(character) === character.outfits.length;
}

export function baseOutfit(character: Character): CharacterOutfit {
  return character.outfits[0];
}

export function roleGroups(book: CharacterBook): CharacterRoleGroup[] {
  return CHARACTER_ROLES.map((role) => ({
    role,
    characters: book.characters.filter((character) => character.role === role.id),
  }));
}

export function progressOf(book: CharacterBook): CharacterProgress {
  const total = book.characters.length;
  const done = book.characters.filter(isReady).length;
  return { done, total, percent: total ? Math.round((done / total) * 100) : 0 };
}

export function targetOf(character: Character, outfit: CharacterOutfit): SheetTarget {
  return { characterId: character.id, outfitId: outfit.id, character, outfit };
}

export function missingSheets(book: CharacterBook): SheetTarget[] {
  return book.characters.flatMap((character) =>
    character.outfits
      .filter((outfit) => activeSheet(outfit) === null)
      .map((outfit) => targetOf(character, outfit)),
  );
}

export function findTarget(book: CharacterBook, ref: SheetRef): SheetTarget | null {
  const character = findCharacter(book, ref.characterId);
  const outfit = character?.outfits.find((item) => item.id === ref.outfitId);
  return character && outfit ? targetOf(character, outfit) : null;
}

export function findCharacter(book: CharacterBook, id: string | null): Character | null {
  return book.characters.find((character) => character.id === id) ?? null;
}

export function kbCandidates(book: CharacterBook, kb: KbCandidate[]): KbCandidate[] {
  const taken = new Set(book.characters.map((character) => character.kbId));
  return kb.filter((item) => !taken.has(item.kbId));
}

export function nameTaken(book: CharacterBook, id: string, name: string): boolean {
  const needle = name.toLocaleLowerCase();
  return book.characters.some(
    (character) => character.id !== id && character.name.toLocaleLowerCase() === needle,
  );
}

export function uniqueName(taken: string[], base: string): string {
  const names = new Set(taken.map((name) => name.toLocaleLowerCase()));
  let n = 1;
  while (names.has(`${base} ${n}`.toLocaleLowerCase())) {
    n += 1;
  }
  return `${base} ${n}`;
}

function nextId(book: CharacterBook, prefix: string): [CharacterBook, string] {
  const seq = book.seq + 1;
  return [{ ...book, seq }, `${prefix}${seq}`];
}

function blankOutfit(id: string, name: string, base: boolean): CharacterOutfit {
  return {
    id,
    name,
    base,
    desc: base ? BASE_OUTFIT_TEXT : '',
    prompt: '',
    versions: [],
    active: null,
  };
}

export interface NewCharacter {
  name: string;
  outfitName: string;
  kbId: string | null;
}

export function addCharacter(book: CharacterBook, input: NewCharacter): [CharacterBook, Character] {
  const [b1, id] = nextId(book, 'C');
  const [b2, baseId] = nextId(b1, 'O');
  const [b3, mainId] = nextId(b2, 'O');
  const character: Character = {
    id,
    name: input.name,
    kbId: input.kbId,
    role: 'support',
    look: '',
    outfits: [blankOutfit(baseId, '', true), blankOutfit(mainId, input.outfitName, false)],
  };
  return [{ ...b3, characters: [...b3.characters, character] }, character];
}

export function addOutfit(
  book: CharacterBook,
  characterId: string,
  name: string,
): [CharacterBook, CharacterOutfit | null] {
  const [next, id] = nextId(book, 'O');
  const outfit = blankOutfit(id, name, false);
  const updated = updateCharacter(next, characterId, (character) => ({
    ...character,
    outfits: [...character.outfits, outfit],
  }));
  return updated === next ? [book, null] : [updated, outfit];
}

export function updateCharacter(
  book: CharacterBook,
  id: string,
  update: (character: Character) => Character,
): CharacterBook {
  let changed = false;
  const characters = book.characters.map((character) => {
    if (character.id !== id) {
      return character;
    }
    changed = true;
    return update(character);
  });
  return changed ? { ...book, characters } : book;
}

export function updateOutfit(
  book: CharacterBook,
  ref: SheetRef,
  update: (outfit: CharacterOutfit) => CharacterOutfit,
): CharacterBook {
  return updateCharacter(book, ref.characterId, (character) => ({
    ...character,
    outfits: character.outfits.map((outfit) =>
      outfit.id === ref.outfitId ? update(outfit) : outfit,
    ),
  }));
}

export function removeCharacter(book: CharacterBook, id: string): CharacterBook {
  return { ...book, characters: book.characters.filter((character) => character.id !== id) };
}

export function removeOutfit(book: CharacterBook, ref: SheetRef): CharacterBook {
  return updateCharacter(book, ref.characterId, (character) =>
    character.outfits.length <= 2
      ? character
      : {
          ...character,
          outfits: character.outfits.filter((outfit) => outfit.id !== ref.outfitId || outfit.base),
        },
  );
}

export function activeSheet(outfit: CharacterOutfit): SheetVersion | null {
  return outfit.versions.find((version) => version.no === outfit.active) ?? null;
}

export function withVersion(outfit: CharacterOutfit, file: SheetFile): CharacterOutfit {
  const no = Math.max(0, ...outfit.versions.map((version) => version.no)) + 1;
  return { ...outfit, versions: [...outfit.versions, { ...file, no }], active: no };
}

export function withActive(outfit: CharacterOutfit, no: number): CharacterOutfit {
  return outfit.versions.some((version) => version.no === no) ? { ...outfit, active: no } : outfit;
}

export function withoutVersion(outfit: CharacterOutfit, no: number): CharacterOutfit {
  const versions = outfit.versions.filter((version) => version.no !== no);
  const latest = versions.length > 0 ? versions[versions.length - 1].no : null;
  return { ...outfit, versions, active: outfit.active === no ? latest : outfit.active };
}

export function canRemoveOutfit(character: Character, outfit: CharacterOutfit): boolean {
  return !outfit.base && character.outfits.length > 2;
}

export function selectedOutfit(
  character: Character | null,
  outfitId: string | null,
): CharacterOutfit | null {
  if (!character) {
    return null;
  }
  return (
    character.outfits.find((outfit) => outfit.id === outfitId) ??
    character.outfits[1] ??
    character.outfits[0]
  );
}

export type PromptValues = Record<'style' | 'name' | 'look' | 'outfit', string>;

function sentence(text: string): string {
  const trimmed = text.trim().replace(/\.+$/, '');
  return trimmed ? `${trimmed}.` : '';
}

function valueOf(values: PromptValues, key: string): string {
  return (values[key as keyof PromptValues] ?? '').trim().replace(/\.+$/, '');
}

function replaceValue(values: PromptValues, _match: string, key: string): string {
  return valueOf(values, key);
}

function filled(line: string, values: PromptValues): string {
  const keys = [...line.matchAll(PLACEHOLDER)].map((match) => match[1]);
  if (keys.some((key) => !valueOf(values, key))) {
    return '';
  }
  return sentence(line.replace(PLACEHOLDER, replaceValue.bind(null, values)));
}

export function interpolatePrompt(
  values: PromptValues,
  template: string[] = PROMPT_TEMPLATE,
): string {
  return template
    .map((line) => filled(line, values))
    .filter(Boolean)
    .join(' ');
}

export function promptValues(
  character: Character,
  outfit: CharacterOutfit,
  style: CharacterStyleId,
): PromptValues {
  return {
    style: styleDef(style).text,
    name: character.name,
    look: character.look,
    outfit: outfit.desc.charAt(0).toLowerCase() + outfit.desc.slice(1),
  };
}
