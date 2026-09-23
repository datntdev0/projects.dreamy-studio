import { AssetRow } from '@features/library/library.assets.models';
import { LibraryKind } from '@features/library/library.models';

export type LibraryPickerItem = AssetRow;

export interface LibraryPickerOptions {
  kinds?: LibraryKind[];
  kind?: LibraryKind;
  locked?: boolean;
  title?: string;
  eyebrow?: string;
  onPick: (item: LibraryPickerItem) => void;
}

export interface LibraryPickerRequest {
  id: number;
  options: LibraryPickerOptions;
}
