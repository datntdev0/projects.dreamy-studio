import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { StorybookBeat } from '@services/models/storybook.models';
import { CoreModule } from '@shared/core.module';
import { durationText } from '@shared/utils/format';

import { StorybookContext } from '../storybook.models';
import { chapterTitle, chapterTotalMs } from '../storybook.rules';
import { StorybookService } from '../storybook.service';
import { StorybookBookActions } from './actions.component';
import { StorybookBookEditor } from './editor.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storybook-book-inspector-panel',
  host: { 'data-testid': 'storybook-book-inspector-panel', class: 'contents' },
  imports: [CoreModule, StorybookBookActions, StorybookBookEditor],
  templateUrl: './inspector.panel.html',
})
export class StorybookBookInspectorPanel {
  private readonly storybook = inject(StorybookService);

  readonly projectId = input.required<number>();
  readonly ctx = computed(this.buildContext.bind(this));
  readonly chapterTitle = chapterTitle;

  span(beat: StorybookBeat): string {
    return `${durationText(beat.startMs)} – ${durationText(beat.endMs)}`;
  }

  length(beat: StorybookBeat): number {
    return Math.round((beat.endMs - beat.startMs) / 1000);
  }

  chapterLength(ctx: StorybookContext): string {
    return ctx.chapter ? durationText(chapterTotalMs(ctx.chapter)) : '';
  }

  private buildContext(): StorybookContext | null {
    return this.storybook.contextOf(this.projectId());
  }
}
