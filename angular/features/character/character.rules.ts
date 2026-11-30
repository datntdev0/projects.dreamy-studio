import { LanguageKey } from '@shared/language/language.models';

// prettier-ignore
import { Character, CharacterBook, CharacterEngineDef, CharacterOutfit, CharacterProgress, CharacterRoleDef, CharacterRoleGroup, CharacterStyleDef, CharacterStyleId, CharacterView, KbCandidate, SheetFile, SheetRef, SheetTarget, SheetVersion } from './character.models';
import { CHARACTER_STYLES } from './character.styles';

const PLACEHOLDER = /\{(\w+)\}/g;
const TRAILING_STOP = /[.。]+$/;

export const CHARACTER_ENGINES: CharacterEngineDef[] = [
  { id: 'flow', labelKey: 'character.engine.flow' },
  { id: 'codex', labelKey: 'character.engine.codex' },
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
  return { engine: 'flow', style: CHARACTER_STYLES[0].id, characters: [], seq: 0 };
}

export function normalizedBook(book: Partial<CharacterBook> | null): CharacterBook {
  const base = emptyBook();
  return {
    engine: book?.engine ?? base.engine,
    style: book?.style ?? base.style,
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
    desc: '',
    prompt: '',
    versions: [],
    active: null,
  };
}

export interface NewCharacter {
  name: string;
  outfitName: string;
  kbId: string | null;
  look: string;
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
    look: input.look,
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

export type PromptValues = Record<'name' | 'look' | 'outfit', string>;

function valueOf(values: PromptValues, key: string): string {
  return (values[key as keyof PromptValues] ?? '').trim().replace(TRAILING_STOP, '');
}

function replaceValue(values: PromptValues, _match: string, key: string): string {
  return valueOf(values, key);
}

function filled(line: string, values: PromptValues): string {
  const keys = [...line.matchAll(PLACEHOLDER)].map((match) => match[1]);
  if (keys.some((key) => !valueOf(values, key))) {
    return '';
  }
  return line.replace(PLACEHOLDER, replaceValue.bind(null, values));
}

export function interpolatePrompt(values: PromptValues, template: string[]): string {
  return template
    .map((line) => filled(line, values))
    .filter(Boolean)
    .join('\n');
}

export function promptValues(
  character: Character,
  outfit: CharacterOutfit,
  style: CharacterStyleDef,
): PromptValues {
  return {
    name: character.name,
    look: character.look,
    outfit: outfit.base ? style.baseOutfit : outfit.desc,
  };
}

export function promptOf(
  character: Character,
  outfit: CharacterOutfit,
  styleId: CharacterStyleId,
): string {
  const style = styleDef(styleId);
  const template = outfit.base ? style.base : style.outfit;
  return interpolatePrompt(promptValues(character, outfit, style), template);
}

export function refOfKey(book: CharacterBook, key: string): SheetRef | null {
  for (const character of book.characters) {
    const outfit = character.outfits.find((item) => taskKey(character.id, item.id) === key);
    if (outfit) {
      return { characterId: character.id, outfitId: outfit.id };
    }
  }
  return null;
}

export function taskKey(characterId: string, outfitId: string): string {
  return `${characterId}-${outfitId}`;
}

export function hasSheetPath(outfit: CharacterOutfit, path: string): boolean {
  return outfit.versions.some((version) => version.path === path);
}
