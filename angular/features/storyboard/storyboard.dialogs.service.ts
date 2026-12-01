import { Injectable, signal } from '@angular/core';

import { StoryboardFrameRef } from './storyboard.models';

export interface StoryboardPreviewState {
  projectId: number;
  frame: StoryboardFrameRef;
  sheet: boolean;
}

@Injectable({ providedIn: 'root' })
export class StoryboardDialogsService {
  private readonly current = signal<StoryboardPreviewState | null>(null);

  readonly preview = this.current.asReadonly();

  openPreview(projectId: number, frame: StoryboardFrameRef): void {
    this.current.set({ projectId, frame, sheet: false });
  }

  showFrame(index: number): void {
    const state = this.current();
    if (state) {
      this.current.set({ ...state, frame: { ...state.frame, index } });
    }
  }

  toggleSheet(): void {
    const state = this.current();
    if (state) {
      this.current.set({ ...state, sheet: !state.sheet });
    }
  }

  close(): void {
    this.current.set(null);
  }
}
