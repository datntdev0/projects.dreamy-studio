import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { WorkflowRun, WorkflowTask, WorkflowTaskState } from '@services/models/workflow.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { stepDef, taskChapterId, WORKFLOW_TASK_ICONS } from '../workflow.rules';
import { WORKFLOW_TASK_KEYS, WORKFLOW_WAIT_KEYS } from '../workflow.rules';
import { WorkflowService } from '../workflow.service';
import { WorkflowBoardChecks } from './checks.component';

const RERUNNABLE: WorkflowTaskState[] = ['done', 'failed', 'review', 'skipped'];

const SKIPPABLE: WorkflowTaskState[] = ['pending', 'queued', 'failed', 'review'];

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-workflow-board-task',
  host: { 'data-testid': 'workflow-board-task', class: 'block' },
  imports: [Icon, CoreModule, WorkflowBoardChecks],
  templateUrl: './task.component.html',
})
export class WorkflowBoardTask {
  readonly workflows = inject(WorkflowService);

  readonly run = input.required<WorkflowRun>();
  readonly task = input.required<WorkflowTask>();
  readonly stateKey = computed(this.buildStateKey.bind(this));
  readonly stateIcon = computed(this.buildStateIcon.bind(this));
  readonly moduleKey = computed(this.buildModuleKey.bind(this));
  readonly waitKey = computed(this.buildWaitKey.bind(this));
  readonly canRerun = computed(this.buildCanRerun.bind(this));
  readonly canSkip = computed(this.buildCanSkip.bind(this));
  readonly canOpen = computed(this.buildCanOpen.bind(this));

  open(): void {
    const task = this.task();
    this.workflows.openTask(this.run(), task.step, task.id);
  }

  rerun(): void {
    this.act('rerun');
  }

  skip(): void {
    this.act('skip');
  }

  private act(action: 'rerun' | 'skip'): void {
    const task = this.task();
    void this.workflows.control(action, { step: task.step, taskId: task.id });
  }

  private buildStateKey(): LanguageKey {
    return WORKFLOW_TASK_KEYS[this.task().state];
  }

  private buildStateIcon(): string {
    return WORKFLOW_TASK_ICONS[this.task().state];
  }

  private buildModuleKey(): LanguageKey {
    return stepDef(this.task().step).moduleKey;
  }

  private buildWaitKey(): LanguageKey | null {
    const task = this.task();
    return task.state === 'queued' && task.waitReason ? WORKFLOW_WAIT_KEYS[task.waitReason] : null;
  }

  private buildCanRerun(): boolean {
    return RERUNNABLE.includes(this.task().state) && !this.workflows.busy();
  }

  private buildCanSkip(): boolean {
    return SKIPPABLE.includes(this.task().state) && !this.workflows.busy();
  }

  private buildCanOpen(): boolean {
    return taskChapterId(this.task()) !== null;
  }
}
