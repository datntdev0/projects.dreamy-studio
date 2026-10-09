import { inject, Injectable } from '@angular/core';
import { StorybookChapter } from '@services/models/storybook.models';
import { StorybookContextService } from '@services/production-storybook-context.service';
import { PipelineRunMessages, ProjectPipelineRuns } from '@services/project-pipeline-runs';

import { imagesRequestOf } from './storybook.images.rules';
import { StorybookImagesDraft } from './storybook.models';

const IMAGES_MESSAGES: PipelineRunMessages = {
  started: 'storybook.images.started',
  done: 'storybook.images.done',
  failed: 'storybook.images.failed',
  cancelled: 'storybook.images.cancelled',
};

@Injectable({ providedIn: 'root' })
export class StorybookImagesService {
  private readonly context = inject(StorybookContextService);
  private readonly runs = new ProjectPipelineRuns(IMAGES_MESSAGES, this.reload.bind(this));

  readonly running = this.runs.running;

  start(
    projectId: number,
    draft: StorybookImagesDraft,
    chapters: StorybookChapter[],
  ): Promise<boolean> {
    return this.runs.start(projectId, imagesRequestOf(projectId, draft, chapters), chapters.length);
  }

  private reload(projectId: number): Promise<void> {
    return this.context.load(projectId);
  }
}
