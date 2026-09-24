import { ChangeDetectionStrategy, Component, computed, HostListener, inject } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { StoryboardDialogsService } from '../storyboard.dialogs.service';
import { StoryboardFrame, StoryboardScene } from '../storyboard.models';
import { framePosition, neighbourFrame, panelPrompt, sceneNoIn } from '../storyboard.rules';
import { SHEET_LAYOUT } from '../storyboard.rules';
import { StoryboardService } from '../storyboard.service';

interface PreviewView {
  scene: StoryboardScene;
  sceneNo: string;
  frame: StoryboardFrame;
  position: number;
  prompt: string;
  sheet: boolean;
  sheetUrl: string | null;
  frameUrl: string;
  prev: number | null;
  next: number | null;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storyboard-preview-dialog',
  host: { 'data-testid': 'storyboard-preview-dialog' },
  imports: [Icon, CoreModule],
  templateUrl: './preview.dialog.html',
})
export class StoryboardPreviewDialog {
  private readonly storyboards = inject(StoryboardService);
  private readonly dialogs = inject(StoryboardDialogsService);

  readonly view = computed(this.buildView.bind(this));

  close(): void {
    this.dialogs.close();
  }

  show(index: number | null): void {
    const state = this.dialogs.preview();
    if (index !== null && state) {
      this.dialogs.showFrame(index);
      this.storyboards.selectFrame(state.projectId, { sceneId: state.frame.sceneId, index });
    }
  }

  toggleSheet(): void {
    this.dialogs.toggleSheet();
  }

  highlightStyle(view: PreviewView): Record<string, string> {
    const { rows, cols } = SHEET_LAYOUT;
    return {
      left: `${(view.frame.col / cols) * 100}%`,
      top: `${(view.frame.row / rows) * 100}%`,
      width: `${100 / cols}%`,
      height: `${100 / rows}%`,
    };
  }

  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    const view = this.view();
    if (!view) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      this.show(view.prev);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      this.show(view.next);
    }
  }

  private buildView(): PreviewView | null {
    const state = this.dialogs.preview();
    const scene = state ? this.storyboards.sceneOf(state.projectId, state.frame.sceneId) : null;
    const frame = scene?.frames.find((item) => item.index === state?.frame.index);
    if (!state || !scene || !frame) {
      return null;
    }
    const board = this.storyboards.boardOf(state.projectId);
    return {
      scene,
      sceneNo: board ? sceneNoIn(board, scene.id) : '',
      frame,
      position: framePosition(scene.frames, frame),
      prompt: panelPrompt(scene.prompt, frame.index),
      sheet: state.sheet && scene.sheet.path !== null,
      sheetUrl: scene.sheet.path ? this.storyboards.mediaUrl(scene.sheet.path) : null,
      frameUrl: this.storyboards.mediaUrl(frame.path),
      prev: neighbourFrame(scene, frame.index, -1),
      next: neighbourFrame(scene, frame.index, 1),
    };
  }
}
