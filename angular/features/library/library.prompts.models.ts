import { CollectionFilter } from './library.models';

export interface PromptFilters {
  query: string;
  collection: CollectionFilter;
  tags: string[];
}

export interface PromptSegment {
  text: string;
  variable: boolean;
}
