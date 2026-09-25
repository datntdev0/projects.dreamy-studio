import { CollectionFilter } from './library.models';

export interface VideoFilters {
  query: string;
  collection: CollectionFilter;
  tags: string[];
}
