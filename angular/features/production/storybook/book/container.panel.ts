import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { DestroyRef, untracked } from '@angular/core';

import { StorybookContext } from '../storybook.models';
import { StorybookService } from '../storybook.service';
import { StorybookBookEmpty } from './empty.component';
import { StorybookBookRail } from './rail.component';
import { StorybookBookStage } from './stage.component';
import { StorybookBookStrip } from './strip.component';
import { StorybookBookToolbar } from './toolbar.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storybook-book-panel',
  host: { 'data-testid': 'storybook-book-panel', class: 'contents' },
  imports: [
    StorybookBookToolbar,
    StorybookBookRail,
    StorybookBookStage,
    StorybookBookStrip,
    StorybookBookEmpty,
  ],
  templateUrl: './container.panel.html',
})
export class StorybookBookPanel {
  private readonly storybook = inject(StorybookService);
  private lastStamp: number | null = null;

  readonly projectId = input.required<number>();
  readonly ctx = computed(this.buildContext.bind(this));
  readonly stamp = computed(this.buildStamp.bind(this));

  constructor() {
    effect(this.ensureData.bind(this));
    effect(this.watchWorkflow.bind(this));
    inject(DestroyRef).onDestroy(this.storybook.stopPlayback.bind(this.storybook));
  }

  private buildContext(): StorybookContext | null {
    return this.storybook.contextOf(this.projectId());
  }

  private buildStamp(): number {
    return this.storybook.workflowStamp(this.projectId());
  }

  private ensureData(): void {
    const projectId = this.projectId();
    untracked(this.storybook.open.bind(this.storybook, projectId));
  }

  private watchWorkflow(): void {
    const stamp = this.stamp();
    const previous = this.lastStamp;
    this.lastStamp = stamp;
    if (previous !== null && previous !== stamp) {
      untracked(this.storybook.reload.bind(this.storybook, this.projectId()));
    }
  }
}
