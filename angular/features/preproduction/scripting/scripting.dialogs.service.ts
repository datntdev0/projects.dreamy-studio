import { Injectable, signal } from '@angular/core';

export type ScriptingDialogKind = 'default';

export interface ScriptingDialogRequest {
  kind: ScriptingDialogKind;
  projectId: number;
}

export interface ScriptingWriteRequest {
  projectId: number;
}

@Injectable({ providedIn: 'root' })
export class ScriptingDialogsService {
  readonly request = signal<ScriptingDialogRequest | null>(null);
  readonly write = signal<ScriptingWriteRequest | null>(null);

  openDefault(projectId: number): void {
    this.open('default', projectId);
  }

  close(): void {
    this.request.set(null);
  }

  openWrite(projectId: number): void {
    this.write.set({ projectId });
  }

  closeWrite(): void {
    this.write.set(null);
  }

  projectIdOf(kind: ScriptingDialogKind): number | null {
    const request = this.request();
    return request?.kind === kind ? request.projectId : null;
  }

  private open(kind: ScriptingDialogKind, projectId: number): void {
    this.request.set({ kind, projectId });
  }
}
