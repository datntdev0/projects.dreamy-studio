import { Injectable, signal } from '@angular/core';

import { LookbookKind, LookbookVariantRef } from './lookbook.models';

export interface LookbookPreviewState {
  projectId: number;
  entryId: string;
  variantId: string;
}

export interface LookbookImportState {
  projectId: number;
  kind: LookbookKind;
}

export interface LookbookLibraryState extends LookbookVariantRef {
  projectId: number;
}

export interface LookbookDescribeState {
  projectId: number;
}

export interface LookbookVisualState {
  projectId: number;
}

@Injectable({ providedIn: 'root' })
export class LookbookDialogsService {
  private readonly previewState = signal<LookbookPreviewState | null>(null);
  private readonly importState = signal<LookbookImportState | null>(null);
  private readonly libraryState = signal<LookbookLibraryState | null>(null);
  private readonly describeState = signal<LookbookDescribeState | null>(null);
  private readonly visualState = signal<LookbookVisualState | null>(null);

  readonly preview = this.previewState.asReadonly();
  readonly import = this.importState.asReadonly();
  readonly library = this.libraryState.asReadonly();
  readonly describe = this.describeState.asReadonly();
  readonly visual = this.visualState.asReadonly();

  openDescribe(projectId: number): void {
    this.describeState.set({ projectId });
  }

  closeDescribe(): void {
    this.describeState.set(null);
  }

  openVisual(projectId: number): void {
    this.visualState.set({ projectId });
  }

  closeVisual(): void {
    this.visualState.set(null);
  }

  openPreview(state: LookbookPreviewState): void {
    this.previewState.set(state);
  }

  openImport(state: LookbookImportState): void {
    this.importState.set(state);
  }

  openLibrary(state: LookbookLibraryState): void {
    this.libraryState.set(state);
  }

  close(): void {
    this.previewState.set(null);
    this.importState.set(null);
    this.libraryState.set(null);
  }
}
