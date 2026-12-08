import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { untracked } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { SelectedFrame, StoryboardContext, StoryboardEngine } from '../storyboard.models';
import { StoryboardTab } from '../storyboard.models';
import { STORYBOARD_ENGINES } from '../storyboard.rules';
import { StoryboardService } from '../storyboard.service';
import { StoryboardHifiInspector } from './hifi-inspector.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storyboard-inspector',
  host: { 'data-testid': 'storyboard-inspector' },
  imports: [Icon, CoreModule, StoryboardHifiInspector],
  templateUrl: './inspector.component.html',
})
export class StoryboardInspector {
  private readonly storyboards = inject(StoryboardService);

  readonly projectId = input.required<number>();
  readonly ctx = computed(this.buildContext.bind(this));
  readonly engines = STORYBOARD_ENGINES;
  readonly tab = computed(this.buildTab.bind(this));

  constructor() {
    effect(this.ensureData.bind(this));
  }

  frameUrl(selected: SelectedFrame): string {
    return this.storyboards.mediaUrl(selected.frame.path);
  }

  setEngine(event: Event): void {
    const target = event.target;
    if (target instanceof HTMLSelectElement) {
      this.storyboards.setEngine(this.projectId(), target.value as StoryboardEngine);
    }
  }

  deselect(): void {
    this.storyboards.selectFrame(this.projectId(), null);
  }

  private buildTab(): StoryboardTab {
    return this.storyboards.viewOf(this.projectId()).tab;
  }

  private buildContext(): StoryboardContext | null {
    return this.storyboards.contextOf(this.projectId());
  }

  private ensureData(): void {
    const projectId = this.projectId();
    untracked(() => void this.storyboards.ensureLoaded(projectId));
  }
}
