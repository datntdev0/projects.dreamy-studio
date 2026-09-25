import { AssetRow, LibraryKind } from '@services/models/library.models';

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
