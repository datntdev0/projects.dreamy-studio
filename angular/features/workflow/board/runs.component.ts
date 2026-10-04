import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Icon } from '@components/icon';
import { isWorkflowActive, WorkflowRun } from '@services/models/workflow.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { rangeText } from '@shared/utils/format';

import { runProgress, runSeqs, WORKFLOW_MODE_KEYS, WORKFLOW_STATUS_KEYS } from '../workflow.rules';
import { WorkflowService } from '../workflow.service';

const STATUS_DOTS: Record<WorkflowRun['status'], string> = {
  running: 'dot-running',
  review: 'dot-warning',
  paused: '',
  failed: 'dot-danger',
  completed: 'dot-success',
  cancelled: '',
};

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-workflow-board-runs',
  host: { 'data-testid': 'workflow-board-runs', class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './runs.component.html',
})
export class WorkflowBoardRuns {
  readonly workflows = inject(WorkflowService);
  readonly canClear = computed(this.buildCanClear.bind(this));

  isActive(run: WorkflowRun): boolean {
    return this.workflows.view() === 'run' && this.workflows.selectedId() === run.id;
  }

  select(run: WorkflowRun): void {
    this.workflows.selectRun(run.id);
  }

  newRun(): void {
    this.workflows.openGallery();
  }

  clearHistory(): void {
    void this.workflows.clearHistory();
  }

  projectName(run: WorkflowRun): string {
    return this.workflows.projectName(run.projectId);
  }

  rangeOf(run: WorkflowRun): string {
    return rangeText(runSeqs(run));
  }

  percent(run: WorkflowRun): number {
    return runProgress(run).percent;
  }

  modeKey(run: WorkflowRun): LanguageKey {
    return WORKFLOW_MODE_KEYS[run.mode];
  }

  statusKey(run: WorkflowRun): LanguageKey {
    return WORKFLOW_STATUS_KEYS[run.status];
  }

  dotClass(run: WorkflowRun): string {
    return STATUS_DOTS[run.status];
  }

  private buildCanClear(): boolean {
    const busy = this.workflows.busy() || this.workflows.loading();
    return !busy && !this.workflows.runs().every(isWorkflowActive);
  }
}
