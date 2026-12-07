import { Injectable, signal } from '@angular/core';

import { LookbookKind } from './lookbook.models';

export interface LookbookPreviewState {
  projectId: number;
  entryId: string;
  variantId: string;
}

export interface LookbookImportState {
  projectId: number;
  kind: LookbookKind;
}

@Injectable({ providedIn: 'root' })
export class LookbookDialogsService {
  private readonly previewState = signal<LookbookPreviewState | null>(null);
  private readonly importState = signal<LookbookImportState | null>(null);

  readonly preview = this.previewState.asReadonly();
  readonly import = this.importState.asReadonly();

  openPreview(state: LookbookPreviewState): void {
    this.previewState.set(state);
  }

  openImport(state: LookbookImportState): void {
    this.importState.set(state);
  }

  close(): void {
    this.previewState.set(null);
    this.importState.set(null);
  }
}
