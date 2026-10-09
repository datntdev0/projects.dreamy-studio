import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { ModeOption } from '@components/mode-option';
import { RangeFields } from '@components/range-fields';
import { Segments } from '@components/segments';
import { StorybookChapter } from '@services/models/storybook.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { fieldChecked } from '@shared/utils/dom';

import { emptyImagesDraft, planImages, STORYBOOK_IMAGES_KIND } from '../storybook.images.rules';
import { STORYBOOK_IMAGES_SCOPE_KEYS } from '../storybook.images.rules';
import { StorybookImagesService } from '../storybook.images.service';
import { StorybookImagesDraft, StorybookImagesPlan, StorybookRunScope } from '../storybook.models';
import { StorybookRunDialogBase } from './dialog.base';

function beatTotal(total: number, chapter: StorybookChapter): number {
  return total + chapter.beats.length;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storybook-images-dialog',
  imports: [Button, Icon, ModeOption, RangeFields, Segments, CoreModule],
  templateUrl: './images.dialog.html',
  host: { 'data-testid': 'storybook-images-dialog' },
})
export class StorybookImagesDialog extends StorybookRunDialogBase<
  StorybookImagesDraft,
  StorybookImagesPlan
> {
  private readonly painter = inject(StorybookImagesService);

  readonly beats = computed(this.buildBeats.bind(this));

  constructor() {
    super(STORYBOOK_IMAGES_KIND);
  }

  scopeKey(scope: StorybookRunScope): LanguageKey {
    return STORYBOOK_IMAGES_SCOPE_KEYS[scope];
  }

  close(): void {
    this.dialogs.closeImages();
  }

  onRedraw(event: Event): void {
    this.patch({ redraw: fieldChecked(event) });
  }

  attemptsValue(): string {
    return String(this.draft().maxAttempts);
  }

  onAttempts(value: string): void {
    this.patch({ maxAttempts: Number(value) });
  }

  protected requestedProjectId(): number | null {
    return this.dialogs.images()?.projectId ?? null;
  }

  protected emptyDraft(): StorybookImagesDraft {
    return emptyImagesDraft();
  }

  protected planOf(
    chapters: StorybookChapter[],
    busy: string[],
    draft: StorybookImagesDraft,
  ): StorybookImagesPlan {
    return planImages(chapters, busy, draft);
  }

  protected run(
    projectId: number,
    draft: StorybookImagesDraft,
    chapters: StorybookChapter[],
  ): Promise<boolean> {
    return this.painter.start(projectId, draft, chapters);
  }

  private buildBeats(): number {
    return this.chapters().reduce(beatTotal, 0);
  }
}
