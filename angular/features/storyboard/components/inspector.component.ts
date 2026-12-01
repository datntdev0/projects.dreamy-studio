// prettier-ignore
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, untracked } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { StoryboardDialogsService } from '../storyboard.dialogs.service';
import { SelectedFrame, StoryboardContext } from '../storyboard.models';
import { StoryboardService } from '../storyboard.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storyboard-inspector',
  host: { 'data-testid': 'storyboard-inspector' },
  imports: [Icon, CoreModule],
  templateUrl: './inspector.component.html',
})
export class StoryboardInspector {
  private readonly storyboards = inject(StoryboardService);
  private readonly dialogs = inject(StoryboardDialogsService);

  readonly projectId = input.required<number>();
  readonly ctx = computed(this.buildContext.bind(this));

  constructor() {
    effect(this.ensureData.bind(this));
  }

  open(selected: SelectedFrame): void {
    this.dialogs.openPreview(this.projectId(), {
      sceneId: selected.scene.id,
      index: selected.frame.index,
    });
  }

  deselect(): void {
    this.storyboards.selectFrame(this.projectId(), null);
  }

  private buildContext(): StoryboardContext | null {
    return this.storyboards.contextOf(this.projectId());
  }

  private ensureData(): void {
    const projectId = this.projectId();
    untracked(() => void this.storyboards.ensureLoaded(projectId));
  }
}
