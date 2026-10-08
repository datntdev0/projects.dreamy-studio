import { inject, Injectable } from '@angular/core';
import { ChapterRow } from '@services/models/novel.models';
import { ProjectChaptersContextService } from '@services/project-chapters-context.service';
import { PipelineRunMessages, ProjectPipelineRuns } from '@services/project-pipeline-runs';

import { ScriptWriteDraft } from './scripting.models';
import { writeRequestOf } from './scripting.write.rules';

const WRITE_MESSAGES: PipelineRunMessages = {
  started: 'scripting.write.started',
  done: 'scripting.write.done',
  failed: 'scripting.write.failed',
  cancelled: 'scripting.write.cancelled',
};

@Injectable({ providedIn: 'root' })
export class ScriptingWriteService {
  private readonly chapters = inject(ProjectChaptersContextService);
  private readonly runs = new ProjectPipelineRuns(WRITE_MESSAGES);

  readonly running = this.runs.running;

  start(projectId: number, draft: ScriptWriteDraft, rows: ChapterRow[]): Promise<boolean> {
    const titles = this.chapters.titlesOf(projectId);
    return this.runs.start(projectId, writeRequestOf(projectId, draft, rows, titles), rows.length);
  }
}
