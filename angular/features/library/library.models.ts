import { AssetRights, LibraryKind } from '@services/models/library.models';
import { LanguageKey } from '@shared/language/language.models';

export type UploadKind = Exclude<LibraryKind, 'voice'>;
export type CollectionFilter = number | 'none' | null;
export const LIBRARY_KINDS: { id: LibraryKind; icon: string; labelKey: LanguageKey }[] = [
  { id: 'image', icon: 'image', labelKey: 'library.kind.image' },
  { id: 'sound', icon: 'music', labelKey: 'library.kind.sound' },
  { id: 'video', icon: 'film', labelKey: 'library.kind.video' },
  { id: 'prompt', icon: 'prompt', labelKey: 'library.kind.prompt' },
  { id: 'voice', icon: 'voice', labelKey: 'library.kind.voice' },
];
export interface TaxonomySelection {
  kind: 'col' | 'tag';
  id: number | string;
}
export const ASSET_RIGHTS: AssetRights[] = ['own', 'licensed', 'free', 'other'];
export const ASSET_RATIOS = [
  ['1/1', '1:1'],
  ['16/9', '16:9'],
  ['9/16', '9:16'],
] as const;
