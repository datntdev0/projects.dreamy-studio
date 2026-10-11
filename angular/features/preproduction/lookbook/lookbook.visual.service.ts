import { inject, Injectable } from '@angular/core';
import { PipelineRunMessages, ProjectPipelineRuns } from '@services/project-pipeline-runs';
import { LanguageService } from '@shared/language/language.service';

import { LookbookVisualDraft } from './lookbook.models';
import { LookbookService } from './lookbook.service';
import { visualRequestOf } from './lookbook.visual.rules';

const VISUAL_MESSAGES: PipelineRunMessages = {
  started: 'lookbook.visual.started',
  done: 'lookbook.visual.done',
  failed: 'lookbook.visual.failed',
  cancelled: 'lookbook.visual.cancelled',
};

@Injectable({ providedIn: 'root' })
export class LookbookVisualService {
  private readonly lookbook = inject(LookbookService);
  private readonly language = inject(LanguageService);
  private readonly runs = new ProjectPipelineRuns(
    VISUAL_MESSAGES,
    this.lookbook.reload.bind(this.lookbook),
  );

  readonly running = this.runs.running;

  start(projectId: number, draft: LookbookVisualDraft): Promise<boolean> {
    const book = this.lookbook.bookOf(projectId);
    const baseName = this.language.translate('lookbook.base.name');
    const request = visualRequestOf(projectId, draft, book, baseName);
    return this.runs.start(projectId, request, request.tasks.length);
  }
}
