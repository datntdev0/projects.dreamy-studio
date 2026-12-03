import { CollectionFilter } from './library.models';

export type ImageViewMode = 'grid' | 'list';

export interface ImageFilters {
  query: string;
  collection: CollectionFilter;
  tags: string[];
}
