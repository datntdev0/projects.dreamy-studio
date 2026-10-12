import { Injectable, signal } from '@angular/core';

export interface ExporterDialogRequestExport {
  kind: 'export';
  projectId: number;
}

export interface ExporterDialogRequestAssemble {
  kind: 'assemble';
  projectId: number;
}

export type ExporterDialogRequest = ExporterDialogRequestExport | ExporterDialogRequestAssemble;

export type ExporterDialogKind = ExporterDialogRequest['kind'];

@Injectable({ providedIn: 'root' })
export class ExporterDialogsService {
  readonly request = signal<ExporterDialogRequest | null>(null);

  openExport(projectId: number): void {
    this.request.set({ kind: 'export', projectId });
  }

  openAssemble(projectId: number): void {
    this.request.set({ kind: 'assemble', projectId });
  }

  close(): void {
    this.request.set(null);
  }

  projectIdOf(kind: ExporterDialogKind): number | null {
    const request = this.request();
    return request?.kind === kind ? request.projectId : null;
  }
}
