import { Injectable, signal } from '@angular/core';

import { AudiobookDialogRequestGenerate } from './audiobook.models';

export type AudiobookDialogRequest = AudiobookDialogRequestGenerate;

export type AudiobookDialogKind = AudiobookDialogRequest['kind'];

@Injectable({ providedIn: 'root' })
export class AudiobookDialogsService {
  readonly request = signal<AudiobookDialogRequest | null>(null);

  openGenerate(projectId: number): void {
    this.request.set({ kind: 'generate', projectId });
  }

  close(): void {
    this.request.set(null);
  }

  projectIdOf(kind: AudiobookDialogKind): number | null {
    const request = this.request();
    return request?.kind === kind ? request.projectId : null;
  }
}
