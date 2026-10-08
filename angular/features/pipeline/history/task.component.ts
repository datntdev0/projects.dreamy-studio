import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { signal } from '@angular/core';
import { Icon } from '@components/icon';
import { PipelineCheck, PipelineSnapshot, PipelineTask } from '@services/models/pipeline.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { formatStamp } from '@shared/utils/format';

import { PipelineChecks } from '../_components/checks.component';
import { PipelineCellState } from '../pipeline.models';
import { hasResultView, PIPELINE_CELL_ICONS, PIPELINE_CELL_STATES } from '../pipeline.rules';
import { canRerunTask, commentsOf } from '../pipeline.rules';
import { PIPELINE_LAYER_KEYS, PIPELINE_STATUS_KEYS } from '../pipeline.rules';
import { PipelineService } from '../pipeline.service';

function invert(value: boolean): boolean {
  return !value;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-pipeline-history-task',
  host: {
    'data-testid': 'pipeline-history-task',
    class: 'pl-trow',
    role: 'row',
    '[class.is-link]': 'canExpand()',
    '[class.is-open]': 'isOpen()',
    '(click)': 'toggle()',
    '[attr.data-state]': 'state()',
    '[attr.data-task-id]': 'task().id',
  },
  imports: [Icon, CoreModule, PipelineChecks],
  templateUrl: './task.component.html',
})
export class PipelineHistoryTask {
  private readonly pipelines = inject(PipelineService);

  readonly pipeline = input.required<PipelineSnapshot>();
  readonly task = input.required<PipelineTask>();
  readonly state = computed(this.buildState.bind(this));
  readonly stateKey = computed(this.buildStateKey.bind(this));
  readonly stateIcon = computed(this.buildStateIcon.bind(this));
  readonly label = computed(this.buildLabel.bind(this));
  readonly canExpand = computed(this.buildCanExpand.bind(this));
  readonly canOpen = computed(this.buildCanOpen.bind(this));
  readonly savedAt = computed(this.buildSavedAt.bind(this));
  readonly canRerun = computed(this.buildCanRerun.bind(this));
  readonly comments = computed(this.buildComments.bind(this));
  readonly expanded = signal(false);
  readonly isOpen = computed(this.buildIsOpen.bind(this));

  layerKey(check: PipelineCheck): LanguageKey {
    return PIPELINE_LAYER_KEYS[check.layer];
  }

  toggle(): void {
    if (this.canExpand()) {
      this.expanded.update(invert);
    }
  }

  rerun(): void {
    void this.pipelines.rerun(this.pipeline(), [this.task()]);
  }

  open(): void {
    this.pipelines.openResult(this.pipeline(), this.task().chapterId);
  }

  private buildState(): PipelineCellState {
    return PIPELINE_CELL_STATES[this.task().status];
  }

  private buildStateKey(): LanguageKey {
    return PIPELINE_STATUS_KEYS[this.task().status];
  }

  private buildStateIcon(): string {
    return PIPELINE_CELL_ICONS[this.state()];
  }

  private buildLabel(): string {
    return this.pipelines.taskLabel(this.pipeline(), this.task());
  }

  private buildCanExpand(): boolean {
    const task = this.task();
    return task.status === 'completed' || task.status === 'failed';
  }

  private buildCanRerun(): boolean {
    return canRerunTask(this.pipeline(), this.task()) && !this.pipelines.rerunning();
  }

  private buildComments(): number {
    return commentsOf(this.task()).length;
  }

  private buildCanOpen(): boolean {
    return this.task().status === 'completed' && hasResultView(this.pipeline());
  }

  private buildSavedAt(): string {
    const task = this.task();
    return task.status === 'completed' && task.finishedAt ? formatStamp(task.finishedAt) : '';
  }

  private buildIsOpen(): boolean {
    return this.canExpand() && this.expanded();
  }
}
