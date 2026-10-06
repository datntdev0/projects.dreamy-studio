import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { signal } from '@angular/core';
import { Icon } from '@components/icon';
import { WorkflowCheck, WorkflowDeliverable, WorkflowRun } from '@services/models/workflow.models';
import { WorkflowTask, WorkflowTaskState } from '@services/models/workflow.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { formatStamp } from '@shared/utils/format';

import { stepDef, taskChapterId, WORKFLOW_LAYER_KEYS } from '../workflow.rules';
import { WORKFLOW_TASK_ICONS } from '../workflow.rules';
import { WORKFLOW_TASK_KEYS, WORKFLOW_WAIT_KEYS } from '../workflow.rules';
import { WorkflowService } from '../workflow.service';
import { WorkflowBoardChecks } from './checks.component';

const RERUNNABLE: WorkflowTaskState[] = ['done', 'failed', 'review', 'skipped'];

const SKIPPABLE: WorkflowTaskState[] = ['pending', 'queued', 'failed', 'review'];

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-workflow-board-task',
  host: {
    'data-testid': 'workflow-board-task',
    class: 'wf-trow',
    role: 'row',
    '[class.is-link]': 'canExpand()',
    '[class.is-open]': 'isOpen()',
    '(click)': 'toggle()',
    '[attr.data-state]': 'task().state',
    '[attr.data-task-id]': 'task().id',
  },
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
  readonly canExpand = computed(this.buildCanExpand.bind(this));
  readonly deliverable = computed(this.buildDeliverable.bind(this));
  readonly savedAt = computed(this.buildSavedAt.bind(this));
  readonly expanded = signal(false);
  readonly isOpen = computed(this.buildIsOpen.bind(this));

  layerKey(check: WorkflowCheck): LanguageKey {
    return WORKFLOW_LAYER_KEYS[check.layer];
  }

  toggle(): void {
    if (this.canExpand()) {
      this.expanded.update(invert);
    }
  }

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

  private buildCanExpand(): boolean {
    return this.task().state === 'done';
  }

  private buildIsOpen(): boolean {
    return this.canExpand() && this.expanded();
  }

  private buildDeliverable(): WorkflowDeliverable | null {
    const match = isDeliverableOf.bind(null, this.task());
    return this.run().deliverables.find(match) ?? null;
  }

  private buildSavedAt(): string {
    const deliverable = this.deliverable();
    return deliverable ? formatStamp(deliverable.savedAt) : '';
  }

  private buildCanOpen(): boolean {
    return taskChapterId(this.task()) !== null;
  }
}

function invert(value: boolean): boolean {
  return !value;
}

function isDeliverableOf(task: WorkflowTask, deliverable: WorkflowDeliverable): boolean {
  return deliverable.taskId === task.id && deliverable.step === task.step;
}
