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

  readonly projectId = input.required<number>();
  readonly ctx = computed(this.buildContext.bind(this));

  constructor() {
    effect(this.ensureData.bind(this));
    inject(DestroyRef).onDestroy(this.storybook.stopPlayback.bind(this.storybook));
  }

  private buildContext(): StorybookContext | null {
    return this.storybook.contextOf(this.projectId());
  }

  private ensureData(): void {
    const projectId = this.projectId();
    untracked(this.storybook.open.bind(this.storybook, projectId));
  }
}
