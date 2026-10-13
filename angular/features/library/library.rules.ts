import { IconSize } from '@components/icon';
import { PickerOption, toPickerOptions } from '@components/picker';
import { AssetRights, KindCounts, LibraryCollection } from '@services/models/library.models';
import { LibraryKind, LibraryTag, toLibraryError } from '@services/models/library.models';
import { LanguageKey } from '@shared/language/language.models';

import { Collectable, CollectionFilter, Dated, PlayButtonSize, Searchable } from './library.models';
import { LibraryTranslate } from './library.models';
export function compareNewest(a: Dated, b: Dated): number {
  return b.createdAt.localeCompare(a.createdAt) || b.id - a.id;
}
function tagContains(needle: string, tag: string): boolean {
  return tag.toLocaleLowerCase().includes(needle);
}
export function matchesNameOrTags(needle: string, item: Searchable): boolean {
  return (
    item.name.toLocaleLowerCase().includes(needle) || item.tags.some(tagContains.bind(null, needle))
  );
}
export function hasAllTags(tags: string[], item: Pick<Collectable, 'tags'>): boolean {
  for (const tag of tags) {
    if (!item.tags.includes(tag)) return false;
  }
  return true;
}
export function matchesCollection(collection: CollectionFilter, item: Collectable): boolean {
  if (collection === null) return true;
  return collection === 'none' ? item.collectionId === null : item.collectionId === collection;
}
export function normalizeTag(value: string): string {
  return value.toLocaleLowerCase().replace(/[#,]/g, ' ').trim().replace(/\s+/g, '-').slice(0, 24);
}
export function enteredTag(event: KeyboardEvent): string | null {
  if (event.key !== 'Enter') return null;
  event.preventDefault();
  return normalizeTag((event.target as HTMLInputElement).value) || null;
}
export function clearTagField(event: KeyboardEvent): void {
  (event.target as HTMLInputElement).value = '';
}
const RIGHTS_KEYS: Record<AssetRights, LanguageKey> = {
  own: 'library.rights.own',
  licensed: 'library.rights.licensed',
  free: 'library.rights.free',
  other: 'library.rights.other',
};
export function rightsKey(rights: AssetRights): LanguageKey {
  return RIGHTS_KEYS[rights];
}
export function collectionCode(id: number): string {
  return `COL-${String(id).padStart(2, '0')}`;
}
export function sumCounts(counts: KindCounts): number {
  return counts.image + counts.sound + counts.video + counts.prompt + counts.voice;
}
function compareTags(a: LibraryTag, b: LibraryTag): number {
  return sumCounts(b.counts) - sumCounts(a.counts) || a.tag.localeCompare(b.tag);
}
export function sortTags(tags: LibraryTag[]): LibraryTag[] {
  return [...tags].sort(compareTags);
}
function hasKindCount(kind: LibraryKind, tag: LibraryTag): boolean {
  return tag.counts[kind] > 0;
}
function compareTagsByKind(kind: LibraryKind, a: LibraryTag, b: LibraryTag): number {
  return b.counts[kind] - a.counts[kind] || a.tag.localeCompare(b.tag);
}
export function tagsForKind(tags: LibraryTag[], kind: LibraryKind): LibraryTag[] {
  return tags.filter(hasKindCount.bind(null, kind)).sort(compareTagsByKind.bind(null, kind));
}
function matchesTag(needle: string, tag: LibraryTag): boolean {
  return !needle || tag.tag.toLocaleLowerCase().includes(needle);
}
export function searchTags(tags: LibraryTag[], query: string): LibraryTag[] {
  return sortTags(tags).filter(matchesTag.bind(null, query.trim().toLocaleLowerCase()));
}
function isSameCollectionName(
  needle: string,
  exceptId: number | undefined,
  collection: LibraryCollection,
): boolean {
  return collection.id !== exceptId && collection.name.toLocaleLowerCase() === needle;
}
export const COLLECTION_NAME_MAX = 80;
export function collectionNameIssue(name: string, duplicate: boolean): LanguageKey | null {
  if (!name) return 'library.error.nameRequired';
  if ([...name].length > COLLECTION_NAME_MAX) return 'library.error.invalidInput';
  return duplicate ? 'library.error.collectionExists' : null;
}
export function hasCollectionName(
  collections: LibraryCollection[],
  name: string,
  exceptId?: number,
): boolean {
  return collections.some(
    isSameCollectionName.bind(null, name.trim().toLocaleLowerCase(), exceptId),
  );
}
const VOICE_ERROR_KEYS: Record<string, string> = {
  voice_not_found: 'library.error.voiceNotFound',
  voice_invalid: 'library.error.voiceInvalid',
  voice_reference_invalid: 'library.error.voiceReferenceInvalid',
  voice_engine_unavailable: 'library.error.voiceEngineUnavailable',
  voice_backend_offline: 'library.error.voiceBackendOffline',
  voice_synthesis_failed: 'library.error.voiceSynthesisFailed',
};

function voiceErrorKey(code: string): string | null {
  return VOICE_ERROR_KEYS[code] ?? null;
}

export function libraryErrorKey(error: unknown): string {
  const code = toLibraryError(error).code;
  if (code === 'collection_exists') return 'library.error.collectionExists';
  if (code === 'invalid_input') return 'library.error.invalidInput';
  if (code === 'tag_exists') return 'library.error.tagExists';
  if (code === 'invalid_tag') return 'library.error.invalidTag';
  if (code === 'image_not_found') return 'library.error.imageNotFound';
  if (code === 'image_unsupported') return 'library.error.imageUnsupported';
  if (code === 'image_too_large') return 'library.error.imageTooLarge';
  if (code === 'image_unreadable') return 'library.error.imageUnreadable';
  if (code === 'sound_not_found') return 'library.error.soundNotFound';
  if (code === 'sound_unsupported') return 'library.error.soundUnsupported';
  if (code === 'sound_too_large') return 'library.error.soundTooLarge';
  if (code === 'sound_unreadable') return 'library.error.soundUnreadable';
  if (code === 'video_not_found') return 'library.error.videoNotFound';
  if (code === 'video_unsupported') return 'library.error.videoUnsupported';
  if (code === 'video_too_large') return 'library.error.videoTooLarge';
  if (code === 'video_unreadable') return 'library.error.videoUnreadable';
  if (code === 'prompt_not_found') return 'library.error.promptNotFound';
  if (code === 'prompt_too_large') return 'library.error.promptTooLarge';
  if (code === 'prompt_unreadable') return 'library.error.promptUnreadable';
  if (code === 'prompt_empty') return 'library.error.promptEmpty';
  if (code === 'prompt_name_invalid') return 'library.error.promptNameInvalid';
  if (code === 'pronunciation_not_found') return 'library.error.pronunciationNotFound';
  if (code === 'pronunciation_invalid') return 'library.error.pronunciationInvalid';
  if (code === 'tag_limit') return 'library.error.tagLimit';
  if (code === 'io') return 'library.error.io';
  return voiceErrorKey(code) ?? 'library.error.generic';
}
export function kindCount(counts: KindCounts, kind: LibraryKind): number {
  return counts[kind];
}
export function fileNameOf(path: string): string {
  const segments = path.split(/[\\/]/);
  const last = segments[segments.length - 1];
  return last || path;
}

export function playIconSize(size: PlayButtonSize): IconSize {
  if (size === 'lg') return 16;
  return size === 'sm' ? 12 : 14;
}

export const LIBRARY_KINDS: { id: LibraryKind; icon: string; labelKey: LanguageKey }[] = [
  { id: 'image', icon: 'image', labelKey: 'common.images' },
  { id: 'sound', icon: 'music', labelKey: 'common.sounds' },
  { id: 'video', icon: 'film', labelKey: 'library.kind.video' },
  { id: 'prompt', icon: 'prompt', labelKey: 'common.prompts' },
  { id: 'voice', icon: 'voice', labelKey: 'library.kind.voice' },
];

export const ASSET_RIGHTS: AssetRights[] = ['own', 'licensed', 'free', 'other'];

export const ASSET_RATIOS = [
  ['1/1', '1:1'],
  ['16/9', '16:9'],
  ['9/16', '9:16'],
] as const;

export const NEW_COLLECTION = '__new';

function collectionOption(collection: LibraryCollection): PickerOption {
  return { value: String(collection.id), label: collection.name };
}

export function collectionPickerOptions(
  collections: LibraryCollection[],
  noneLabel: string,
  newLabel: string | null = null,
): PickerOption[] {
  const options = [{ value: '', label: noneLabel }, ...collections.map(collectionOption)];
  return newLabel === null ? options : [...options, { value: NEW_COLLECTION, label: newLabel }];
}

export function collectionPickerValue(id: number | null): string {
  return id === null ? '' : String(id);
}

export function collectionIdOf(value: string): number | null {
  return value ? Number(value) : null;
}

function rightsLabel(translate: LibraryTranslate, rights: AssetRights): string {
  return translate(rightsKey(rights));
}

export function rightsPickerOptions(translate: LibraryTranslate): PickerOption[] {
  return toPickerOptions(ASSET_RIGHTS, rightsLabel.bind(null, translate));
}
