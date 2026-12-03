import { CollectionFilter } from './library.models';

export interface SoundFilters {
  query: string;
  collection: CollectionFilter;
  tags: string[];
}
