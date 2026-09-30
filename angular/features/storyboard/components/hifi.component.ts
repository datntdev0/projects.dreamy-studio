import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { HifiContext } from '../storyboard.hifi.models';
import { StoryboardHifiService } from '../storyboard.hifi.service';
import { StoryboardChapter } from '../storyboard.models';
import { StoryboardHifiScene } from './hifi-scene.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storyboard-hifi',
  host: { 'data-testid': 'storyboard-hifi', class: 'contents' },
  imports: [Icon, CoreModule, StoryboardHifiScene],
  templateUrl: './hifi.component.html',
})
export class StoryboardHifiView {
  private readonly hifi = inject(StoryboardHifiService);

  readonly ctx = input.required<HifiContext>();
  readonly chapter = input.required<StoryboardChapter>();

  offline(): boolean {
    return this.hifi.offline()[this.ctx().projectId] === true;
  }

  clearSelection(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.hifi.selectFrame(this.ctx().projectId, null);
    }
  }
}
