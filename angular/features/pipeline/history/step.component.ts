import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { signal } from '@angular/core';
import { Icon } from '@components/icon';
import { PipelineCheck, PipelineSnapshot, PipelineTask } from '@services/models/pipeline.models';
import { PipelineSubtask } from '@services/models/pipeline.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { formatStamp } from '@shared/utils/format';

import { PipelineChecks } from '../_components/checks.component';
import { PipelineCellState, PipelineSubtaskCell, PipelineTally } from '../pipeline.models';
import { canRerunTask, commentsOf, durationLabel, failingMessagesOf } from '../pipeline.rules';
import { formatDuration, hasResultView, hasSubtasks } from '../pipeline.rules';
import { retrySubtasksOf, stepSubtaskTally } from '../pipeline.rules';
import { PIPELINE_CELL_ICONS, PIPELINE_CELL_STATE_KEYS } from '../pipeline.rules';
import { PIPELINE_LAYER_KEYS, subtaskStateOf, taskStateOf } from '../pipeline.rules';
import { PipelineService } from '../pipeline.service';

const NUMBERED_STATES: PipelineCellState[] = ['running', 'verifying', 'queued'];

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'li[app-pipeline-history-step]',
  host: {
    'data-testid': 'pipeline-history-step',
    class: 'pl-sr',
    '[class.border-t]': 'index() > 0',
    '[class.is-open]': 'isOpen()',
    '[attr.data-state]': 'state()',
    '[attr.data-task-id]': 'task().id',
  },
  imports: [Icon, CoreModule, PipelineChecks],
  templateUrl: './step.component.html',
})
export class PipelineHistoryStep {
  private readonly pipelines = inject(PipelineService);
  private readonly languageService = inject(LanguageService);

  readonly pipeline = input.required<PipelineSnapshot>();
  readonly task = input.required<PipelineTask>();
  readonly index = input(0);
  readonly state = computed(this.buildState.bind(this));
  readonly stateKey = computed(this.buildStateKey.bind(this));
  readonly nodeIcon = computed(this.buildNodeIcon.bind(this));
  readonly label = computed(this.buildLabel.bind(this));
  readonly tally = computed(this.buildTally.bind(this));
  readonly subtaskCount = computed(this.buildSubtaskCount.bind(this));
  readonly cells = computed(this.buildCells.bind(this));
  readonly canExpand = computed(this.buildCanExpand.bind(this));
  readonly canOpen = computed(this.buildCanOpen.bind(this));
  readonly canRerun = computed(this.buildCanRerun.bind(this));
  readonly rerunTip = computed(this.buildRerunTip.bind(this));
  readonly savedAt = computed(this.buildSavedAt.bind(this));
  readonly expanded = signal<boolean | null>(null);
  readonly isOpen = computed(this.buildIsOpen.bind(this));

  layerKey(check: PipelineCheck): LanguageKey {
    return PIPELINE_LAYER_KEYS[check.layer];
  }

  time(): string {
    const task = this.task();
    if (task.finishedAt) {
      return durationLabel(task);
    }
    if (!task.startedAt) {
      return '';
    }
    return formatDuration(this.pipelines.now() - new Date(task.startedAt).getTime());
  }

  toggle(): void {
    this.expanded.set(!this.isOpen());
  }

  rerun(): void {
    void this.pipelines.rerun(this.pipeline(), [this.task()]);
  }

  open(): void {
    this.pipelines.openResult(this.pipeline(), this.task().chapterId);
  }

  private buildState(): PipelineCellState {
    return taskStateOf(this.task());
  }

  private buildStateKey(): LanguageKey {
    return PIPELINE_CELL_STATE_KEYS[this.state()];
  }

  private buildNodeIcon(): string {
    const state = this.state();
    return NUMBERED_STATES.includes(state) ? '' : PIPELINE_CELL_ICONS[state];
  }

  private buildLabel(): string {
    return this.pipelines.taskLabel(this.pipeline(), this.task());
  }

  private buildTally(): PipelineTally | null {
    const task = this.task();
    return task.subtasks.length > 0 ? stepSubtaskTally(task) : null;
  }

  private buildSubtaskCount(): string {
    const tally = this.tally();
    if (!tally) {
      return '';
    }
    return this.pipelines.tallyText(tally, this.pipelines.subtaskNoun(this.pipeline().kind));
  }

  private buildCells(): PipelineSubtaskCell[] {
    const task = this.task();
    return task.subtasks.map(this.cellOf.bind(this, task));
  }

  private cellOf(task: PipelineTask, subtask: PipelineSubtask): PipelineSubtaskCell {
    const state = subtaskStateOf(task, subtask);
    return {
      id: subtask.id,
      label: this.subtaskLabel(subtask),
      state,
      icon: PIPELINE_CELL_ICONS[state],
      attempt: this.attemptText(state, subtask.attempts),
      tip: this.tipOf(state, subtask),
    };
  }

  private subtaskLabel(subtask: PipelineSubtask): string {
    return this.pipelines.subtaskLabel(this.pipeline().kind, subtask);
  }

  private attemptText(state: PipelineCellState, attempts: number): string {
    if (attempts <= 1) {
      return '';
    }
    return `×${attempts}`;
  }

  private attemptsLabel(attempts: number): string {
    return this.languageService.translate('pipeline.task.attempts', { count: attempts });
  }

  private tipOf(state: PipelineCellState, subtask: PipelineSubtask): string {
    if (state === 'failed' && subtask.error) {
      return subtask.error;
    }
    const head = `${this.subtaskLabel(subtask)} · ${this.stateText(state, subtask.attempts)}`;
    return [head, ...failingMessagesOf(subtask.checks)].join('\n');
  }

  private stateText(state: PipelineCellState, attempts: number): string {
    if (state === 'verifying') {
      return this.languageService.translate('pipeline.subtask.verifying', {
        attempt: Math.max(1, attempts),
      });
    }
    const text = this.languageService.translate(PIPELINE_CELL_STATE_KEYS[state]);
    return attempts > 1 ? `${text} · ${this.attemptsLabel(attempts)}` : text;
  }

  private buildCanExpand(): boolean {
    const task = this.task();
    return task.subtasks.length > 0 || task.status === 'completed' || task.status === 'failed';
  }

  private buildCanOpen(): boolean {
    return this.task().status === 'completed' && hasResultView(this.pipeline());
  }

  private buildCanRerun(): boolean {
    return canRerunTask(this.pipeline(), this.task()) && !this.pipelines.rerunning();
  }

  private buildRerunTip(): string {
    const pipeline = this.pipeline();
    const task = this.task();
    const retry = retrySubtasksOf(task).length;
    if (hasSubtasks(pipeline.kind) && retry > 0) {
      return this.languageService.translate('pipeline.action.retrySubtasks', {
        count: retry,
        noun: this.pipelines.subtaskNoun(pipeline.kind),
      });
    }
    const comments = commentsOf(task).length;
    return comments > 0
      ? this.languageService.translate('pipeline.action.rerunFeedback', { count: comments })
      : this.languageService.translate('pipeline.action.rerun');
  }

  private buildSavedAt(): string {
    const task = this.task();
    return task.status === 'completed' && task.finishedAt ? formatStamp(task.finishedAt) : '';
  }

  private buildIsOpen(): boolean {
    if (!this.canExpand()) {
      return false;
    }
    return this.expanded() ?? this.isLive();
  }

  private isLive(): boolean {
    return this.task().status === 'running' && this.task().subtasks.length > 0;
  }
}
