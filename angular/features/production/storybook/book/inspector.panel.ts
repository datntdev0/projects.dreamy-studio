import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { StorybookBeat, StorybookEntry } from '@services/models/storybook.models';
import { CoreModule } from '@shared/core.module';
import { durationText } from '@shared/utils/format';

import { StorybookContext } from '../storybook.models';
import { chapterTitle, chapterTotalMs } from '../storybook.rules';
import { StorybookService } from '../storybook.service';
import { StorybookBookEditor } from './editor.component';
import { StorybookBookPicture } from './picture.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storybook-book-inspector-panel',
  host: { 'data-testid': 'storybook-book-inspector-panel', class: 'contents' },
  imports: [Icon, CoreModule, StorybookBookEditor, StorybookBookPicture],
  templateUrl: './inspector.panel.html',
})
export class StorybookBookInspectorPanel {
  private readonly storybook = inject(StorybookService);

  readonly projectId = input.required<number>();
  readonly ctx = computed(this.buildContext.bind(this));
  readonly cast = computed(this.buildCast.bind(this));
  readonly place = computed(this.buildPlace.bind(this));
  readonly chapterTitle = chapterTitle;

  url(path: string): string {
    return this.storybook.imageUrl(path);
  }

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

  private buildCast(): StorybookEntry[] {
    const ctx = this.ctx();
    const ids = ctx?.focus?.cast ?? [];
    return ids.flatMap((id) => ctx?.entries[id] ?? []);
  }

  private buildPlace(): StorybookEntry | null {
    const ctx = this.ctx();
    const id = ctx?.focus?.place;
    return (id && ctx?.entries[id]) || null;
  }
}
