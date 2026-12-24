import { Injectable, signal } from '@angular/core';

export interface ExporterDialogRequestExport {
  kind: 'export';
  projectId: number;
}

export interface ExporterDialogRequestSequences {
  kind: 'sequences';
  projectId: number;
}

export interface ExporterDialogRequestSpectrum {
  kind: 'spectrum';
  projectId: number;
}

export type ExporterDialogRequest =
  ExporterDialogRequestExport | ExporterDialogRequestSequences | ExporterDialogRequestSpectrum;

export type ExporterDialogKind = ExporterDialogRequest['kind'];

@Injectable({ providedIn: 'root' })
export class ExporterDialogsService {
  readonly request = signal<ExporterDialogRequest | null>(null);

  openExport(projectId: number): void {
    this.request.set({ kind: 'export', projectId });
  }

  openSequences(projectId: number): void {
    this.request.set({ kind: 'sequences', projectId });
  }

  openSpectrum(projectId: number): void {
    this.request.set({ kind: 'spectrum', projectId });
  }

  close(): void {
    this.request.set(null);
  }

  projectIdOf(kind: ExporterDialogKind): number | null {
    const request = this.request();
    return request?.kind === kind ? request.projectId : null;
  }
}
