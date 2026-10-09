import { Injectable, signal } from '@angular/core';

export interface StorybookBeatsRequest {
  projectId: number;
}

@Injectable({ providedIn: 'root' })
export class StorybookDialogsService {
  private readonly beatsState = signal<StorybookBeatsRequest | null>(null);

  readonly beats = this.beatsState.asReadonly();

  openBeats(projectId: number): void {
    this.beatsState.set({ projectId });
  }

  closeBeats(): void {
    this.beatsState.set(null);
  }
}
