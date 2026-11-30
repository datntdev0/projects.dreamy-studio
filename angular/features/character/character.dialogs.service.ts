import { Injectable, signal } from '@angular/core';

import { SheetRef } from './character.models';

export type CharacterDialogKind = 'generate' | 'import' | 'library' | 'preview' | 'template';

export interface CharacterDialogState {
  kind: CharacterDialogKind;
  projectId: number;
  refs: SheetRef[];
}

@Injectable({ providedIn: 'root' })
export class CharacterDialogsService {
  private readonly current = signal<CharacterDialogState | null>(null);

  readonly state = this.current.asReadonly();

  stateOf(kind: CharacterDialogKind): CharacterDialogState | null {
    const state = this.current();
    return state && state.kind === kind ? state : null;
  }

  openGenerate(projectId: number, refs: SheetRef[]): void {
    this.current.set({ kind: 'generate', projectId, refs });
  }

  openImport(projectId: number): void {
    this.current.set({ kind: 'import', projectId, refs: [] });
  }

  openLibrary(projectId: number, ref: SheetRef): void {
    this.current.set({ kind: 'library', projectId, refs: [ref] });
  }

  openPreview(projectId: number, ref: SheetRef): void {
    this.current.set({ kind: 'preview', projectId, refs: [ref] });
  }

  openTemplate(projectId: number, refs: SheetRef[]): void {
    this.current.set({ kind: 'template', projectId, refs });
  }

  close(): void {
    this.current.set(null);
  }
}
