import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { ModeOption } from '@components/mode-option';
import { RangeFields } from '@components/range-fields';
import { SegmentOption, Segments } from '@components/segments';
import { StorybookChapter } from '@services/models/storybook.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { fieldChecked } from '@shared/utils/dom';

import {
  emptyBeatsDraft,
  hasAudio,
  planBeats,
  STORYBOOK_BEATS_KIND,
} from '../storybook.beats.rules';
import { STORYBOOK_BEAT_SECONDS, STORYBOOK_BEATS_SCOPE_KEYS } from '../storybook.beats.rules';
import { StorybookBeatsService } from '../storybook.beats.service';
import { StorybookBeatsDraft, StorybookBeatsPlan, StorybookRunScope } from '../storybook.models';
import { StorybookRunDialogBase } from './dialog.base';

function toSecondsOption(value: number): SegmentOption {
  return { value: String(value), label: `${value}s` };
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storybook-beats-dialog',
  imports: [Button, Icon, ModeOption, RangeFields, Segments, CoreModule],
  templateUrl: './beats.dialog.html',
  host: { 'data-testid': 'storybook-beats-dialog' },
})
export class StorybookBeatsDialog extends StorybookRunDialogBase<
  StorybookBeatsDraft,
  StorybookBeatsPlan
> {
  private readonly writer = inject(StorybookBeatsService);

  readonly secondsOptions = STORYBOOK_BEAT_SECONDS.map(toSecondsOption);
  readonly voiced = computed(this.buildVoiced.bind(this));

  constructor() {
    super(STORYBOOK_BEATS_KIND);
  }

  scopeKey(scope: StorybookRunScope): LanguageKey {
    return STORYBOOK_BEATS_SCOPE_KEYS[scope];
  }

  close(): void {
    this.dialogs.closeBeats();
  }

  onOverwrite(event: Event): void {
    this.patch({ overwrite: fieldChecked(event) });
  }

  secondsValue(): string {
    return String(this.draft().beatSeconds);
  }

  onSeconds(value: string): void {
    this.patch({ beatSeconds: Number(value) });
  }

  attemptsValue(): string {
    return String(this.draft().maxAttempts);
  }

  onAttempts(value: string): void {
    this.patch({ maxAttempts: Number(value) });
  }

  protected requestedProjectId(): number | null {
    return this.dialogs.beats()?.projectId ?? null;
  }

  protected emptyDraft(): StorybookBeatsDraft {
    return emptyBeatsDraft();
  }

  protected planOf(
    chapters: StorybookChapter[],
    busy: string[],
    draft: StorybookBeatsDraft,
  ): StorybookBeatsPlan {
    return planBeats(chapters, busy, draft);
  }

  protected run(
    projectId: number,
    draft: StorybookBeatsDraft,
    chapters: StorybookChapter[],
  ): Promise<boolean> {
    return this.writer.start(projectId, draft, chapters);
  }

  private buildVoiced(): number {
    return this.chapters().filter(hasAudio).length;
  }
}
