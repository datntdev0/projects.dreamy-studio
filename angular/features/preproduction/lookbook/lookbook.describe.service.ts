import { inject, Injectable } from '@angular/core';
import { ChapterRow } from '@services/models/novel.models';
import { PipelineRunMessages, ProjectPipelineRuns } from '@services/project-pipeline-runs';

import { describeRequestOf } from './lookbook.describe.rules';
import { LookbookDescribeDraft } from './lookbook.models';
import { LookbookService } from './lookbook.service';

const DESCRIBE_MESSAGES: PipelineRunMessages = {
  started: 'lookbook.describe.started',
  done: 'lookbook.describe.done',
  failed: 'lookbook.describe.failed',
  cancelled: 'lookbook.describe.cancelled',
};

@Injectable({ providedIn: 'root' })
export class LookbookDescribeService {
  private readonly lookbook = inject(LookbookService);
  private readonly runs = new ProjectPipelineRuns(
    DESCRIBE_MESSAGES,
    this.lookbook.reload.bind(this.lookbook),
  );

  readonly running = this.runs.running;

  start(projectId: number, draft: LookbookDescribeDraft, rows: ChapterRow[]): Promise<boolean> {
    return this.runs.start(projectId, describeRequestOf(projectId, draft, rows), rows.length);
  }
}
