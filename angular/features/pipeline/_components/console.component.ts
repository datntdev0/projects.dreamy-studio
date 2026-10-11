import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { PipelineLogLine, PipelineSnapshot, PipelineTask } from '@services/models/pipeline.models';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { formatClock } from '@shared/utils/format';

import { PipelineConsoleRow, PipelineLogEntry } from '../pipeline.models';
import { durationLabel, lineRowOf, logOf, outcomeOf } from '../pipeline.rules';
import { PIPELINE_LOG_KEYS, PIPELINE_STATUS_KEYS } from '../pipeline.rules';
import { PipelineService } from '../pipeline.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-pipeline-console',
  host: { 'data-testid': 'pipeline-console', class: 'contents' },
  imports: [CoreModule],
  templateUrl: './console.component.html',
})
export class PipelineConsole {
  private readonly pipelines = inject(PipelineService);
  private readonly languageService = inject(LanguageService);

  readonly pipeline = input.required<PipelineSnapshot>();
  readonly rows = computed(this.buildRows.bind(this));

  clock(row: PipelineConsoleRow): string {
    return formatClock(row.time);
  }

  private buildRows(): PipelineConsoleRow[] {
    const pipeline = this.pipeline();
    const lines = this.pipelines.linesOf(pipeline.id);
    if (lines.length > 0) {
      return lines.map(this.lineRow.bind(this, pipeline));
    }
    return logOf(pipeline).map(this.entryRow.bind(this, pipeline));
  }

  private lineRow(pipeline: PipelineSnapshot, line: PipelineLogLine): PipelineConsoleRow {
    const task =
      line.taskId === null ? undefined : pipeline.tasks.find(isTask.bind(null, line.taskId));
    return lineRowOf(line, task ? this.pipelines.taskTag(pipeline, task) : '');
  }

  private entryRow(
    pipeline: PipelineSnapshot,
    entry: PipelineLogEntry,
    index: number,
  ): PipelineConsoleRow {
    return {
      key: `e${index}`,
      time: entry.time,
      level: entry.level,
      scope: '',
      text: this.entryText(pipeline, entry),
    };
  }

  private entryText(pipeline: PipelineSnapshot, entry: PipelineLogEntry): string {
    return this.languageService.translate(PIPELINE_LOG_KEYS[entry.kind], {
      id: pipeline.id,
      kind: this.pipelines.kindLabel(pipeline.kind),
      target: pipeline.target,
      total: pipeline.total,
      noun: this.pipelines.stepNoun(pipeline.kind),
      done: pipeline.done,
      failed: pipeline.failed,
      status: this.languageService.translate(PIPELINE_STATUS_KEYS[outcomeOf(pipeline)]),
      duration: durationLabel(pipeline),
      label: entry.task ? this.pipelines.taskLabel(pipeline, entry.task) : '',
      progress: entry.task?.progress ?? 0,
      error: entry.task?.error ?? '',
    });
  }
}

function isTask(taskId: number, task: PipelineTask): boolean {
  return task.id === taskId;
}
