import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { PipelineSnapshot, PipelineTask } from '@services/models/pipeline.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { PipelineCellState, PipelineTaskGroup } from '../pipeline.models';
import { durationLabel, formatDuration, hasResultView } from '../pipeline.rules';
import { retryTasksOf } from '../pipeline.rules';
import { PIPELINE_CELL_ICONS, PIPELINE_CELL_STATES, PIPELINE_STATUS_KEYS } from '../pipeline.rules';
import { PipelineService } from '../pipeline.service';

function isFailed(task: PipelineTask): boolean {
  return task.status === 'failed';
}

function errorLine(task: PipelineTask): string {
  return `${task.segmentId ?? task.id} · ${task.error}`;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-pipeline-history-chapter',
  host: {
    'data-testid': 'pipeline-history-chapter',
    class: 'pl-trow',
    role: 'row',
    '[attr.data-state]': 'state()',
    '[attr.data-chapter-id]': 'group().chapterId',
  },
  imports: [Icon, CoreModule],
  templateUrl: './chapter.component.html',
})
export class PipelineHistoryChapter {
  private readonly pipelines = inject(PipelineService);

  readonly pipeline = input.required<PipelineSnapshot>();
  readonly group = input.required<PipelineTaskGroup>();
  readonly state = computed(this.buildState.bind(this));
  readonly stateKey = computed(this.buildStateKey.bind(this));
  readonly stateIcon = computed(this.buildStateIcon.bind(this));
  readonly label = computed(this.buildLabel.bind(this));
  readonly errorTip = computed(this.buildErrorTip.bind(this));
  readonly canOpen = computed(this.buildCanOpen.bind(this));
  readonly retryable = computed(this.buildRetryable.bind(this));
  readonly canRetry = computed(this.buildCanRetry.bind(this));

  time(): string {
    const group = this.group();
    if (group.finishedAt) {
      return durationLabel(group);
    }
    if (!group.startedAt) {
      return '—';
    }
    return formatDuration(this.pipelines.now() - new Date(group.startedAt).getTime());
  }

  open(): void {
    this.pipelines.openResult(this.pipeline(), this.group().chapterId);
  }

  retry(): void {
    void this.pipelines.rerun(this.pipeline(), this.retryable());
  }

  private buildState(): PipelineCellState {
    return PIPELINE_CELL_STATES[this.group().status];
  }

  private buildStateKey(): LanguageKey {
    return PIPELINE_STATUS_KEYS[this.group().status];
  }

  private buildStateIcon(): string {
    return PIPELINE_CELL_ICONS[this.state()];
  }

  private buildLabel(): string {
    return this.pipelines.chapterLabelOf(this.pipeline(), this.group().chapterId);
  }

  private buildErrorTip(): string {
    return this.group().tasks.filter(isFailed).map(errorLine).join('\n');
  }

  private buildRetryable(): PipelineTask[] {
    return retryTasksOf(this.pipeline(), this.group().tasks);
  }

  private buildCanRetry(): boolean {
    return this.retryable().length > 0 && !this.pipelines.rerunning();
  }

  private buildCanOpen(): boolean {
    return this.group().done > 0 && hasResultView(this.pipeline());
  }
}
