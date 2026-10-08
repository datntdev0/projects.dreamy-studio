import { inject, Injectable, signal } from '@angular/core';

import { AudiobookDialogRequestGenerate } from './audiobook.models';
import { AudiobookService } from './audiobook.service';

export type AudiobookDialogRequest = AudiobookDialogRequestGenerate;

export type AudiobookDialogKind = AudiobookDialogRequest['kind'];

@Injectable({ providedIn: 'root' })
export class AudiobookDialogsService {
  private readonly audiobook = inject(AudiobookService);

  readonly request = signal<AudiobookDialogRequest | null>(null);

  async openGenerate(projectId: number): Promise<void> {
    await this.audiobook.ensureLoaded(projectId);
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
