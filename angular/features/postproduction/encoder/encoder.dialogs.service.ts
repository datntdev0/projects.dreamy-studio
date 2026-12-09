import { Injectable, signal } from '@angular/core';

export interface EncoderDialogRequestExport {
  kind: 'export';
  projectId: number;
}

export interface EncoderDialogRequestAssemble {
  kind: 'assemble';
  projectId: number;
}

export type EncoderDialogRequest = EncoderDialogRequestExport | EncoderDialogRequestAssemble;

export type EncoderDialogKind = EncoderDialogRequest['kind'];

@Injectable({ providedIn: 'root' })
export class EncoderDialogsService {
  readonly request = signal<EncoderDialogRequest | null>(null);

  openExport(projectId: number): void {
    this.request.set({ kind: 'export', projectId });
  }

  openAssemble(projectId: number): void {
    this.request.set({ kind: 'assemble', projectId });
  }

  close(): void {
    this.request.set(null);
  }

  projectIdOf(kind: EncoderDialogKind): number | null {
    const request = this.request();
    return request?.kind === kind ? request.projectId : null;
  }
}
