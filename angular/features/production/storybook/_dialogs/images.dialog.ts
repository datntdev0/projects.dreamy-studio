import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { ModeOption } from '@components/mode-option';
import { RangeFields } from '@components/range-fields';
import { SegmentOption, Segments } from '@components/segments';
import { StorybookChapter, StorybookImageEngine } from '@services/models/storybook.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { fieldChecked } from '@shared/utils/dom';

import { emptyImagesDraft, planImages, STORYBOOK_IMAGES_KIND } from '../storybook.images.rules';
import { STORYBOOK_IMAGES_SCOPE_KEYS } from '../storybook.images.rules';
import { StorybookImagesService } from '../storybook.images.service';
import { StorybookImagesDraft, StorybookImagesPlan, StorybookRunScope } from '../storybook.models';
import { STORYBOOK_ENGINES } from '../storybook.rules';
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
  private readonly languageService = inject(LanguageService);

  readonly engineOptions = computed(this.buildEngineOptions.bind(this));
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

  onEngine(value: string): void {
    this.patch({ engine: value as StorybookImageEngine });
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

  private buildEngineOptions(): SegmentOption[] {
    return STORYBOOK_ENGINES.map(this.toEngineOption.bind(this));
  }

  private toEngineOption(engine: {
    id: StorybookImageEngine;
    labelKey: LanguageKey;
  }): SegmentOption {
    return { value: engine.id, label: this.languageService.translate(engine.labelKey) };
  }
}
