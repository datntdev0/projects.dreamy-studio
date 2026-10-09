import { inject, Injectable } from '@angular/core';
import { StorybookChapter } from '@services/models/storybook.models';
import { StorybookContextService } from '@services/production-storybook-context.service';
import { PipelineRunMessages, ProjectPipelineRuns } from '@services/project-pipeline-runs';

import { beatsRequestOf } from './storybook.beats.rules';
import { StorybookBeatsDraft } from './storybook.models';

const BEATS_MESSAGES: PipelineRunMessages = {
  started: 'storybook.beats.started',
  done: 'storybook.beats.done',
  failed: 'storybook.beats.failed',
  cancelled: 'storybook.beats.cancelled',
};

@Injectable({ providedIn: 'root' })
export class StorybookBeatsService {
  private readonly context = inject(StorybookContextService);
  private readonly runs = new ProjectPipelineRuns(BEATS_MESSAGES, this.reload.bind(this));

  readonly running = this.runs.running;

  start(
    projectId: number,
    draft: StorybookBeatsDraft,
    chapters: StorybookChapter[],
  ): Promise<boolean> {
    return this.runs.start(projectId, beatsRequestOf(projectId, draft, chapters), chapters.length);
  }

  private reload(projectId: number): Promise<void> {
    return this.context.load(projectId);
  }
}
