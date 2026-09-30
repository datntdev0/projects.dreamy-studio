import { ChangeDetectionStrategy, Component, computed, HostListener, inject } from '@angular/core';
import { input } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { SelectedFrame, StoryboardFrame } from '../storyboard.models';
import { StoryboardService } from '../storyboard.service';

interface FramePreview {
  selected: SelectedFrame;
  url: string;
  position: number;
  previous: StoryboardFrame | null;
  next: StoryboardFrame | null;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storyboard-preview-dialog',
  host: { 'data-testid': 'sb-preview-dialog' },
  imports: [Icon, CoreModule],
  templateUrl: './preview.dialog.html',
})
export class StoryboardPreviewDialog {
  private readonly storyboards = inject(StoryboardService);

  readonly projectId = input.required<number>();
  readonly view = computed(this.buildView.bind(this));

  close(): void {
    this.storyboards.selectFrame(this.projectId(), null);
  }

  show(frame: StoryboardFrame | null): void {
    const view = this.view();
    if (view && frame) {
      const sceneId = view.selected.scene.id;
      this.storyboards.selectFrame(this.projectId(), { sceneId, index: frame.index });
    }
  }

  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    const view = this.view();
    if (!view) {
      return;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      this.show(view.previous);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      this.show(view.next);
    }
  }

  private buildView(): FramePreview | null {
    const selected = this.storyboards.contextOf(this.projectId())?.selected;
    if (!selected) {
      return null;
    }
    const frames = selected.scene.frames;
    const position = frames.findIndex((frame) => frame.index === selected.frame.index);
    return {
      selected,
      url: this.storyboards.mediaUrl(selected.frame.path),
      position,
      previous: frames[position - 1] ?? null,
      next: frames[position + 1] ?? null,
    };
  }
}
