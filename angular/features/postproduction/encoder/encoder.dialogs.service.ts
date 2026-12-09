import { Injectable, signal } from '@angular/core';

export interface EncoderDialogRequestExport {
  kind: 'export';
  projectId: number;
}

export type EncoderDialogRequest = EncoderDialogRequestExport;

export type EncoderDialogKind = EncoderDialogRequest['kind'];

@Injectable({ providedIn: 'root' })
export class EncoderDialogsService {
  readonly request = signal<EncoderDialogRequest | null>(null);

  openExport(projectId: number): void {
    this.request.set({ kind: 'export', projectId });
  }

  close(): void {
    this.request.set(null);
  }

  projectIdOf(kind: EncoderDialogKind): number | null {
    const request = this.request();
    return request?.kind === kind ? request.projectId : null;
  }
}
