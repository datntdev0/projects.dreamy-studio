import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { WorkflowRun, WorkflowStepId, WorkflowTaskState } from '@services/models/workflow.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { WorkflowStepRow } from '../workflow.models';
import { stepRows, WORKFLOW_TASK_ICONS, WORKFLOW_TASK_KEYS } from '../workflow.rules';
import { WorkflowService } from '../workflow.service';
import { WorkflowBoardTask } from './task.component';

const LEGEND: WorkflowTaskState[] = [
  'done',
  'running',
  'verifying',
  'review',
  'queued',
  'failed',
  'skipped',
  'pending',
];

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-workflow-board-steps',
  host: { 'data-testid': 'workflow-board-steps', class: 'block min-w-0' },
  imports: [Icon, CoreModule, WorkflowBoardTask],
  templateUrl: './steps.component.html',
})
export class WorkflowBoardSteps {
  private readonly workflows = inject(WorkflowService);

  readonly run = input.required<WorkflowRun>();
  readonly legend = LEGEND;
  readonly rows = computed(this.buildRows.bind(this));

  isGated(step: WorkflowStepId): boolean {
    return this.run().gates.includes(step);
  }

  isExpanded(row: WorkflowStepRow): boolean {
    return row.tasks.length > 0 && this.workflows.expandedSteps().includes(row.step.id);
  }

  stateKey(state: WorkflowTaskState): LanguageKey {
    return WORKFLOW_TASK_KEYS[state];
  }

  stateIcon(state: WorkflowTaskState): string {
    return WORKFLOW_TASK_ICONS[state];
  }

  toggle(row: WorkflowStepRow): void {
    this.workflows.toggleStep(row.step.id);
  }

  private buildRows(): WorkflowStepRow[] {
    return stepRows(this.run());
  }
}
