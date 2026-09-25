import { LibraryKind } from '@services/models/library.models';
import { LanguageKey, LanguageParams } from '@shared/language/language.models';

export type UploadKind = Exclude<LibraryKind, 'voice'>;
export type CollectionFilter = number | 'none' | null;
export interface TaxonomySelection {
  kind: 'col' | 'tag';
  id: number | string;
}

export interface Dated {
  id: number;
  createdAt: string;
}

export interface Searchable {
  name: string;
  tags: string[];
}

export interface Collectable {
  tags: string[];
  collectionId: number | null;
}

export type PlayButtonSize = 'sm' | 'lg' | null;

export interface AssetFilters {
  query: string;
  collection: number | null;
  tags: string[];
}

export type LibraryTranslate = (key: LanguageKey, params?: LanguageParams) => string;
