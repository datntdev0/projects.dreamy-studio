import { Injectable, signal } from '@angular/core';

export interface StorybookDialogRequest {
  projectId: number;
}

@Injectable({ providedIn: 'root' })
export class StorybookDialogsService {
  private readonly beatsState = signal<StorybookDialogRequest | null>(null);
  private readonly imagesState = signal<StorybookDialogRequest | null>(null);

  readonly beats = this.beatsState.asReadonly();
  readonly images = this.imagesState.asReadonly();

  openBeats(projectId: number): void {
    this.beatsState.set({ projectId });
  }

  closeBeats(): void {
    this.beatsState.set(null);
  }

  openImages(projectId: number): void {
    this.imagesState.set({ projectId });
  }

  closeImages(): void {
    this.imagesState.set(null);
  }
}
